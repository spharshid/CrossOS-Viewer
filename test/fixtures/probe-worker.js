importScripts('probe.js');
(async () => {
  const env = await self.collectEnvironment();
  let headers = null;
  try { headers = await (await fetch('/echo')).json(); } catch (e) { headers = { error: String(e) }; }
  self.postMessage({ env, headers });
})();
