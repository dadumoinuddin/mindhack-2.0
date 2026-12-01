/**
 * Where the Techfest forms and siteadmin.html send their requests.
 *
 *  ""  (empty) → automatic: same server that serves the page (python server.py),
 *                or http://localhost:5000 when the page is opened from disk.
 *
 *  Static hosts (GitHub Pages, Netlify…) have no Python server. Host server.py
 *  somewhere (Render, Railway, PythonAnywhere, a college server…) and put its
 *  public URL here, e.g.  "https://mindhack-api.onrender.com"  (no trailing slash).
 *  On that server also set  SITEADMIN_CROSS_SITE=1  in .env so login works
 *  across the two domains.
 */
window.TF_API_BASE = "";
