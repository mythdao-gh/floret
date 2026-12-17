// Explicit user-gesture bridge activation. activeTab + scripting scope the
// linked content bridge to the currently selected tab; no all-sites access.
const status = document.getElementById("status");
document.getElementById("connect").addEventListener("click", async () => {
  status.textContent = "Connecting this tab…";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url ?? "")) throw new Error("Open the floret website in this tab first.");
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["linked-content.js"] });
    status.textContent = "Connected for this tab. The website's floret client owns the wallet.";
  } catch (error) {
    status.textContent = error.message ?? String(error);
  }
});
