// extension/src/content.js
const detail = Object.freeze({
	info: {
		uuid: "floret-6963",
		name: "floret",
		icon: "data:image/svg+xml,<svg/>",
		rdns: "xyz.floret"
	},
	provider: {
		request: (req) => chrome.runtime.sendMessage({
			type: "provider",
			request: req
		}).then((r) => {
			if (!r.ok) throw Object.assign(new Error(r.error), { code: 4001 });
			return r.result;
		}),
		on() {},
		removeListener() {}
	}
});
function announce() {
	window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
}
window.addEventListener("eip6963:requestProvider", announce);
announce();
