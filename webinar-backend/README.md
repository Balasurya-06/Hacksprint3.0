## Deploy the webinar

Create a LiveKit Cloud project, disable automatic room creation and configure sufficient participant concurrency for guests plus staff. Set the NestJS Vercel project root to webinar-backend and use Node 22. Configure DATABASE_URL (pooled PostgreSQL), LIVEKIT_URL (wss URL), LIVEKIT_API_KEY, LIVEKIT_API_SECRET, WEBINAR_ADMIN_EMAIL and WEBINAR_START_CODE (a long random secret). Apply schema.sql once to the shared database before deployment. No Redis setup is required.

Set WEBINAR_API_ORIGIN on the frontend to the HTTPS NestJS deployment origin without a trailing slash and redeploy. For local development put the same backend variables in webinar-backend/.env, run npm ci, npm run build and npm start from this directory, and set WEBINAR_API_ORIGIN=http://localhost:3001 for the frontend. Open /webinar and expand Host access. Use a second browser to join as a guest. Keep the code private unless a delegated administrator needs to end the event.
