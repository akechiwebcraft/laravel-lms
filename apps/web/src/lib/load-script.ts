/**
 * Load an external `<script>` exactly once per `src`, no matter how many components ask for it.
 *
 * Both video embed players (YouTube IFrame API, Vimeo Player.js) need their provider's SDK
 * script loaded before they can construct a player, and a lesson can hold several videos from
 * the same provider — each mounting its own player component. Without this cache every one of
 * them would inject a duplicate `<script>` tag and race to be the one whose `onload` resolves.
 */
const cache = new Map<string, Promise<void>>();

export function loadScript(src: string): Promise<void> {
  const cached = cache.get(src);
  if (cached) return cached;

  const promise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`Failed to load script: ${src}`));
    document.head.appendChild(el);
  });

  cache.set(src, promise);
  return promise;
}
