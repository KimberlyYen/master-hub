import type { NextAuthConfig } from "next-auth";
import { GUEST_MODE_COOKIE, hasGuestCookie } from "./app/lib/guestMode";

export const authConfig = {
  pages: {
    signIn: "/login",
  },
  providers: [],
  callbacks: {
    authorized({ auth, request: { nextUrl, cookies } }) {
      const isLoggedIn = !!auth?.user;
      const isGuest = hasGuestCookie(cookies.get(GUEST_MODE_COOKIE)?.value);
      const pathname = nextUrl.pathname;

      // /api/reminders/cron 由排程呼叫，沒有登入狀態，改由 CRON_SECRET 保護
      if (
        pathname.startsWith("/api/auth") ||
        pathname.startsWith("/api/notify") ||
        pathname === "/api/reminders/cron"
      ) {
        return true;
      }

      if (pathname === "/login") {
        if (isLoggedIn || isGuest) {
          return Response.redirect(new URL("/applications", nextUrl));
        }
        return true;
      }

      return isLoggedIn || isGuest;
    },
  },
} satisfies NextAuthConfig;
