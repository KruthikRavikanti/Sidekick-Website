# Sidekick-Website

The site at www.sidekickedu.com. It is plain HTML with no build step: `index.html`, pictures and fonts in `assets/`, and two copies of Sidekick games in `worlds/`. Vercel publishes `main` by itself.

**Forms.** The waitlist, comments, teachers and students forms each save a row in the "Sidekick website forms" Google Sheet, in the Sidekick Google account. Resumes go in that account's "Sidekick resumes" folder. The script that receives them is in the Sheet under Extensions > Apps Script. After changing it, use Deploy > Manage deployments > Edit > New version, so its address stays the same.
