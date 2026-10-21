/**
 * Vercel Serverless Function serving /l/magic for Rota Spike S3.
 *
 * Requirements:
 * - Reads token from query parameter.
 * - Attempts client-side automatic redirect to rota://spike-s3?token=<token>.
 * - Provides visible fallback "Open Rota" button with identical rota:// URL.
 * - Displays "If nothing happens, the Rota app may not be installed on this phone".
 * - Never logs the token value; logs only request arrival and token presence.
 */

export default async function handler(req, res) {
  const tokenParam = req.query?.token;
  const rawToken = Array.isArray(tokenParam) ? tokenParam[0] : tokenParam;
  const hasToken = Boolean(rawToken && String(rawToken).trim().length > 0);

  // Security / Privacy: Never log the token value. Only log presence.
  console.log(`[SPIKE S3 LANDING] Request arrived at /l/magic. Token present: ${hasToken}`);

  const safeToken = hasToken ? String(rawToken).trim() : '';
  const encodedToken = encodeURIComponent(safeToken);
  const rotaUrl = safeToken ? `rota://spike-s3?token=${encodedToken}` : 'rota://spike-s3';
  const escapedRotaUrl = rotaUrl.replace(/"/g, '&quot;');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Opening Rota...</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background-color: #f7f9fa;
      color: #111827;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
    }
    .card {
      background: #ffffff;
      max-width: 420px;
      width: 100%;
      border-radius: 12px;
      padding: 32px 24px;
      box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1);
      text-align: center;
    }
    h1 {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 12px;
      color: #0f172a;
    }
    p {
      font-size: 15px;
      line-height: 1.5;
      color: #475569;
      margin-bottom: 24px;
    }
    .btn {
      display: inline-block;
      width: 100%;
      padding: 14px 20px;
      background-color: #0066cc;
      color: #ffffff;
      text-decoration: none;
      font-size: 16px;
      font-weight: 600;
      border-radius: 8px;
      transition: background-color 0.2s ease;
    }
    .btn:hover, .btn:active {
      background-color: #0052a3;
    }
    .fallback-note {
      font-size: 13px;
      color: #64748b;
      margin-top: 24px;
      margin-bottom: 0;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>Opening Rota</h1>
    <p>We are opening the Rota app on your device.</p>
    <a id="open-btn" class="btn" href="${escapedRotaUrl}">Open Rota</a>
    <p class="fallback-note">If nothing happens, the Rota app may not be installed on this phone.</p>
  </div>
  <script>
    (function() {
      var targetUrl = ${JSON.stringify(rotaUrl)};
      if (targetUrl) {
        try {
          // Attempt automatic redirection to custom scheme
          window.location.replace(targetUrl);
        } catch (e) {
          // Automatic redirect blocked by browser; user can tap button
        }
      }
    })();
  </script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  return res.status(200).send(html);
}
