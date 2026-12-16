# Arc UI (uiarc.dev) adaptations

Five workspace and landing pieces were adapted from free Arc UI components. Free Arc UI source is published under the MIT license below ([uiarc.dev/license](https://uiarc.dev/license), checked 2026-12-16). No Pro source was used.

Source fetched from the registry JSON on 2026-12-16. None of it was copied verbatim: each piece was rebuilt on the app's own primitives (Radix, shadcn `ui/*`, Tailwind tokens) and copy.

| Arc UI item          | Registry                                      | Adapted in                                                                            |
| -------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| User menu            | https://uiarc.dev/r/user-menu.json            | `src/client/pages/v2/AccountMenu.tsx`, `account-menu.css`                             |
| Onboarding checklist | https://uiarc.dev/r/onboarding-checklist.json | `src/client/pages/v2/WorkspaceGuide.tsx`, `setup-checklist.css`, `workspace-guide.ts` |
| Badge                | https://uiarc.dev/r/badge.json                | `src/client/components/ui/badge.tsx`                                                  |
| Notification center  | https://uiarc.dev/r/notification-center.json  | `src/client/pages/v2/WorkspaceNotifications.tsx`, `workspace-notifications.ts`        |
| Site footer          | https://uiarc.dev/r/site-footer.json          | `src/client/marketing/Navigation.tsx` (`Footer`), `marketing.css`                     |

Left out on purpose: the user menu's presence status and theme switch (the app has no dark theme toggle), the footer newsletter form and status link (no backend for either), and Arc's own motion tokens.

## License

```
MIT License

Copyright (c) 2026 Elia Kuratli

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
