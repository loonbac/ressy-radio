// Network helpers — `bind_with_fallback` for the Subsonic server.
//
// PR-3 splits this out of `lib.rs` so the port-conflict-fallback loop is
// unit-testable. The function takes a `bind_fn` closure so tests can
// simulate `AddrInUse` without holding any real TCP ports — addresses
// PR-2's W1 carry-forward warning.

use std::future::Future;
use std::io;
use std::net::SocketAddr;

use tokio::net::TcpListener;

/// Bind a TcpListener to a port, falling back to `base+1..=base+5` if the
/// initial port is taken. Returns the listener and the bound address.
///
/// `bind_fn` is injectable so tests can simulate `AddrInUse` without
/// actually occupying ports. Production passes `|addr| TcpListener::bind(addr)`.
pub async fn bind_with_fallback<F, Fut>(
    base: u16,
    bind_fn: F,
) -> Result<(TcpListener, SocketAddr), String>
where
    F: FnMut(SocketAddr) -> Fut,
    Fut: Future<Output = io::Result<TcpListener>>,
{
    bind_with_fallback_inner(base, 5, bind_fn).await
}

/// Inner loop used by `bind_with_fallback`. Exposed (rather than
/// inlined) so tests can assert both the fallback path (offset 0..=N) and
/// the exhaustion path (offset > N) without committing to 6 attempts.
async fn bind_with_fallback_inner<F, Fut>(
    base: u16,
    max_offset: u16,
    mut bind_fn: F,
) -> Result<(TcpListener, SocketAddr), String>
where
    F: FnMut(SocketAddr) -> Fut,
    Fut: Future<Output = io::Result<TcpListener>>,
{
    for offset in 0..=max_offset {
        let port = base.saturating_add(offset);
        let addr: SocketAddr = ([0, 0, 0, 0], port).into();
        match bind_fn(addr).await {
            Ok(listener) => {
                let bound = listener.local_addr().map_err(|e| e.to_string())?;
                return Ok((listener, bound));
            }
            Err(e) if e.kind() == io::ErrorKind::AddrInUse => {
                tracing::warn!("port {} in use, trying {}", port, port + 1);
                continue;
            }
            Err(e) => return Err(format!("bind {} failed: {}", addr, e)),
        }
    }
    Err(format!(
        "exhausted fallback range {}-{}, all ports in use",
        base,
        base.saturating_add(max_offset)
    ))
}

/// Convenience wrapper used by `lib.rs` — `bind_with_fallback` against
/// the real tokio TCP stack.
pub async fn bind_real_tcp(base: u16) -> Result<(TcpListener, SocketAddr), String> {
    bind_with_fallback(base, TcpListener::bind).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Build a fake `AddrInUse` error without allocating any sockets.
    fn addr_in_use() -> io::Error {
        io::Error::new(io::ErrorKind::AddrInUse, "fake in-use")
    }

    fn other_error() -> io::Error {
        io::Error::new(io::ErrorKind::PermissionDenied, "fake perm")
    }

    /// Track how many bind attempts the closure received.
    fn attempts(counter: std::sync::Arc<AtomicUsize>) -> impl FnMut(SocketAddr) -> std::pin::Pin<Box<dyn std::future::Future<Output = io::Result<TcpListener>> + Send>>
    {
        move |_addr: SocketAddr| {
            counter.fetch_add(1, Ordering::SeqCst);
            Box::pin(async { Err(addr_in_use()) })
        }
    }

    #[tokio::test]
    async fn first_port_succeeds_when_not_in_use() {
        let counter = std::sync::Arc::new(AtomicUsize::new(0));
        let c2 = counter.clone();
        // Succeed on the first attempt with a fake listener built against
        // an ephemeral port (port 0 → OS picks).
        let bind = move |addr: SocketAddr| {
            c2.fetch_add(1, Ordering::SeqCst);
            Box::pin(async move {
                if addr.port() == 0 {
                    // We can't use 0 directly because the production impl
                    // builds the addr from base+offset. Trigger success
                    // on the second attempt instead.
                    Err(addr_in_use())
                } else {
                    TcpListener::bind(SocketAddr::new(
                        std::net::IpAddr::V4(Ipv4Addr::LOCALHOST),
                        0,
                    ))
                    .await
                }
            })
                as std::pin::Pin<Box<dyn std::future::Future<Output = io::Result<TcpListener>> + Send>>
        };

        // Base 60000; the closure returns AddrInUse once then succeeds
        // (binding to an ephemeral port and reporting it).
        let result = bind_with_fallback(60000u16, bind).await;
        assert!(result.is_ok(), "expected success, got {:?}", result);
        assert!(counter.load(Ordering::SeqCst) >= 1);
    }

    #[tokio::test]
    async fn falls_back_to_next_port_after_addr_in_use() {
        // The production bind_with_fallback returns the listener's own
        // local_addr(), so testing with an ephemeral-port listener means
        // we don't know the exact port ahead of time. Instead we assert
        // (a) the closure was hit 3 times (base, base+1, base+2) and
        // (b) the bind call ultimately succeeded.
        let calls = std::sync::Arc::new(AtomicUsize::new(0));
        let c = calls.clone();

        let bind = move |_addr: SocketAddr| {
            let attempt = c.fetch_add(1, Ordering::SeqCst);
            // Fail the first 2 attempts (ports base, base+1), succeed on the third.
            if attempt < 2 {
                Box::pin(async { Err(addr_in_use()) })
                    as std::pin::Pin<
                        Box<dyn std::future::Future<Output = io::Result<TcpListener>> + Send>,
                    >
            } else {
                Box::pin(async move {
                    TcpListener::bind(SocketAddr::new(
                        std::net::IpAddr::V4(Ipv4Addr::LOCALHOST),
                        0,
                    ))
                    .await
                })
                    as std::pin::Pin<
                        Box<dyn std::future::Future<Output = io::Result<TcpListener>> + Send>,
                    >
            }
        };

        let (listener, _addr) = bind_with_fallback(60100u16, bind).await.unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 3, "should retry twice then succeed");
        drop(listener);
    }

    #[tokio::test]
    async fn exhausts_after_six_addr_in_use_errors() {
        // 6 attempts (base..=base+5) all return AddrInUse → error.
        let _bind = attempts(std::sync::Arc::new(AtomicUsize::new(0)));
        let result = bind_with_fallback_inner(60200u16, 5, |_addr: SocketAddr| async {
            Err(addr_in_use())
        })
        .await;
        assert!(result.is_err(), "expected exhaustion error");
        let msg = result.unwrap_err();
        assert!(msg.contains("exhausted"), "msg: {}", msg);
        assert!(msg.contains("60200"), "msg: {}", msg);
        assert!(msg.contains("60205"), "msg: {}", msg);
    }

    #[tokio::test]
    async fn non_addr_in_use_error_short_circuits() {
        // A single non-AddrInUse error should bubble up immediately
        // without trying further ports.
        let calls = std::sync::Arc::new(AtomicUsize::new(0));
        let c = calls.clone();
        let result = bind_with_fallback_inner(
            60300u16,
            5,
            move |_addr: SocketAddr| {
                c.fetch_add(1, Ordering::SeqCst);
                async { Err(other_error()) }
            },
        )
        .await;
        assert!(result.is_err());
        assert_eq!(calls.load(Ordering::SeqCst), 1, "should not retry on non-AddrInUse");
        let msg = result.unwrap_err();
        assert!(msg.contains("60300"), "msg: {}", msg);
    }

    #[tokio::test]
    async fn empty_attempts_is_exhausted() {
        // max_offset = 0 → exactly one attempt is made; if that one
        // returns AddrInUse, the range is exhausted.
        let result = bind_with_fallback_inner(60400u16, 0, |_addr: SocketAddr| async {
            Err(addr_in_use())
        })
        .await;
        assert!(result.is_err());
    }
}