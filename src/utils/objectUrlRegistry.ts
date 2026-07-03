/**
 * Tracks object URLs by owner id and provides bulk cleanup.
 * Used by ArtworkService to manage the lifecycle of thumbnail object URLs.
 */
export class ObjectUrlRegistry {
  private map = new Map<string, string[]>();

  /** Register an object URL under the given owner id. */
  register(ownerId: string, url: string): void {
    const existing = this.map.get(ownerId);
    if (existing) {
      existing.push(url);
    } else {
      this.map.set(ownerId, [url]);
    }
  }

  /** Revoke all object URLs for a specific owner and remove them from the registry. */
  revoke(ownerId: string): void {
    const urls = this.map.get(ownerId);
    if (!urls) return;
    for (const url of urls) {
      URL.revokeObjectURL(url);
    }
    this.map.delete(ownerId);
  }

  /** Revoke every object URL in the registry and clear it. */
  revokeAll(): void {
    for (const [, urls] of this.map) {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
    }
    this.map.clear();
  }

  /** Return the total number of registered URLs across all owners. */
  getCount(): number {
    let count = 0;
    for (const [, urls] of this.map) {
      count += urls.length;
    }
    return count;
  }
}
