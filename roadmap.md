# Remaining

- Audit and repair the existing rendering and responsive chat experience without replacing working screens.
- Replace email-based member access with owner-provisioned username/password accounts, while preserving the exact three-member limit and server-enforced roles/status.
- Verify persisted chat, realtime updates, replies, reactions, read state, media uploads, albums, and search with real member sessions.
- Audit sign-out privacy, private media access, PWA install/offline behavior, and Vercel production build/configuration.
- Configure a Lovable Emails sender domain only if email delivery is still needed; the chosen username-only flow does not collect member email addresses, so member invite/reset links cannot use email.
- Before public publishing, update the app-link setting to the final published URL; the ZIP contained no existing accounts, records, or uploaded media to restore.