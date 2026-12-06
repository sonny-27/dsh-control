// DSH 0.2.3 keeps a session's title in its log: Session has no `title` field and
// the `sessionTitle` service folds the latest `session/title` event. Older
// harnesses exposed it on the session or its metadata, so both are still read.
export function sessionTitle(ctx, session) {
  if (!session) return '';
  try {
    const title = ctx?.get?.('sessionTitle')?.get?.(session)?.title;
    if (typeof title === 'string' && title.trim()) return title.trim();
  } catch { /* a harness without the service, or a session it cannot fold */ }
  const legacy = session.title ?? session.meta?.title;
  return typeof legacy === 'string' ? legacy.trim() : '';
}
