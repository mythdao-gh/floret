// Optional bridge for a page already running the floret link client. The
// wallet itself remains in the website's service worker; this extension only
// gives the page a MessageChannel handoff point.
window.addEventListener("message", async (event) => {
  if (event.source !== window || event.origin !== location.origin ||
      event.data?.source !== "floret-page" || event.data?.type !== "connect" ||
      event.data?.version !== 1 || !event.ports?.[0]) return;
  const pagePort = event.ports[0];
  try {
    if (!navigator.serviceWorker) throw new Error("website service worker is unavailable");
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active ?? navigator.serviceWorker.controller;
    if (!worker) throw new Error("website service worker is unavailable");
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => pagePort.postMessage(data);
    pagePort.onmessage = ({ data }) => {
      // The content-script bridge is dApp-facing, not the trusted wallet UI
      // channel. Keep it to EIP-1193 and never forward seal/unlock/storage RPC.
      if (data?.floret !== "link" || data.version !== 1 ||
          data.request?.type !== "provider" || typeof data.request?.request?.method !== "string") return;
      channel.port1.postMessage(data);
    };
    channel.port1.start();
    pagePort.start();
    worker.postMessage({ floret: "link-connect", version: 1 }, [channel.port2]);
  } catch (error) {
    pagePort.postMessage({ floret: "link-error", error: String(error?.message ?? error) });
  }
});
