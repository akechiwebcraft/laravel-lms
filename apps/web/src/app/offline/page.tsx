/**
 * What a navigation gets when the network is gone (E28).
 *
 * Static and sessionless on purpose: it is served from the service worker's cache, so it must not
 * depend on a session, a translation fetched at request time, or anything else that needs the
 * network it is there because of. The copy is deliberately plain English rather than an i18n key
 * for the same reason — a message catalogue is one more thing that has to have loaded.
 *
 * It also says the one useful, true thing: lesson progress recorded offline is already queued and
 * will be sent when the connection returns (E9.8), so a learner who has been working does not
 * think they have lost it.
 */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
      <h1 className="text-xl font-semibold text-fg">You are offline</h1>
      <p className="mt-2 text-sm text-fg-muted">
        This page needs a connection. Once you are back online it will load normally — try again then, or use
        the browser&rsquo;s back button to return to something already open.
      </p>
      <p className="mt-4 text-sm text-fg-muted">
        Anything you marked as read while offline is saved on this device and will be sent automatically when
        the connection returns. You do not need to do it again.
      </p>
    </main>
  );
}
