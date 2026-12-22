// Limits on what staff type into requests, shared by the server and the
// request forms. Free of server imports so the Next.js app can bundle it.

// A drop request's optional reason (Step 6c). Admins see it; it is never
// emailed, notified or audited.
export const REQUEST_REASON_MAX = 200;

// A time-off request's optional note (Step 7b; Baba, Dec 22). Admins and the
// requester see it; never emailed, notified or audited. The form hints
// "Only admins see this. Don't include medical details or resident
// information."
export const TIME_OFF_NOTE_MAX = 200;
