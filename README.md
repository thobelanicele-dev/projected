This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Demo mode and the Behaviour Guard

```bash
npm run demo
```

This opens the whole app at [http://localhost:3100](http://localhost:3100) with its own test database (`.local-db-demo`). Every real key is replaced with a blank, so it can't reach the live database, send email or take payments. AI trade plans don't work in this mode. Sign up with any made-up email address: the verification link is printed in the terminal.

The live site is closed to the public. `proxy.ts` opens the app while developing on a computer, and for logged-in people whose verified email is in `PREMIUM_ACCESS_EMAILS`. They use the faint "Log in" link in the homepage footer.

How the guard fits together:

1. A trade arrives. For now it comes from the simulator at `/guard/simulator`, which only exists in development with a local database.
2. `app/lib/guard/service.ts` saves it and asks `app/lib/guard/engine.ts` what to do. The engine has no database or network, so it's easy to test.
3. If the guard steps in, the moment and any break are saved, and an email goes out when things get more serious.
4. Open pages ask `/api/guard/status` every 5 seconds, then show the alert or the break screen. `/api/plan` also refuses new plans during a break.

Stricter rules start at once. Looser ones wait for the next trading day. The guard can't stop trades at a broker, and nothing in the app should say it does.

## Keeping AI costs under control

Both AI routes (`/api/plan` and `/api/backtest/interpret`) go through `app/lib/aiLimits.ts` before calling the AI.

- **Per person:** monthly limits are in `app/lib/planLimits.ts`. After 10 failed AI requests in a day, that person has to wait until the next day.
- **Everyone together:** 100 AI requests a day. Set `AI_DAILY_TOTAL` to change it.
- **Turn AI off for one person:** set `ai_off` to true on their row in the `users` table. It works straight away.
- **Turn AI off for everyone:** set `AI_OFF=true`, then redeploy.
- **Answer length:** every answer has a maximum length.

Days start at midnight UTC. Also keep a monthly spending limit set in the Anthropic Console, as the last line of defence.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
