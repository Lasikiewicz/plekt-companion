import { api, ask, byId, onChanged, renderStatus } from "../lib/page.js";

function render(view) {
  renderStatus(view);
  byId("settings").classList.toggle("primary", byId("sync").hidden);
}

const load = async (type = "view") => render((await ask(type)).view);

byId("sync").addEventListener("click", () => load("sync"));
byId("settings").addEventListener("click", async () => {
  await api.runtime.openOptionsPage();
  window.close();
});
onChanged(() => load());
await load();
await load("refresh");
