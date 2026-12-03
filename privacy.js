import { listendeckServer } from "./shared/api.js";

const form = document.getElementById("forget-form");
const input = document.getElementById("forget-user");
const button = document.getElementById("forget-btn");
const statusEl = document.getElementById("forget-status");

let confirmFor = "";

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle("is-error", isError);
}

input?.addEventListener("input", () => {
  confirmFor = "";
  button.textContent = "Delete";
  setStatus("");
});

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = input.value.trim();
  if (!username) {
    setStatus("Enter a ListenBrainz username.", true);
    return;
  }
  if (confirmFor !== username.toLowerCase()) {
    confirmFor = username.toLowerCase();
    button.textContent = "Confirm";
    setStatus(`Press Confirm to delete the cached listens for ${username}. This cannot be undone.`);
    return;
  }

  button.disabled = true;
  setStatus("Deleting…");
  try {
    const result = await listendeckServer.forget(username);
    setStatus(
      result?.deleted
        ? `Done. The listening cache no longer holds anything for ${username}.`
        : `The listening cache held nothing for ${username}.`
    );
    input.value = "";
  } catch (err) {
    setStatus(
      err?.status === 503
        ? "The listening cache is not running right now, so there is nothing to delete. Try again later."
        : "Could not reach the listening cache. Try again in a moment.",
      true
    );
  } finally {
    confirmFor = "";
    button.textContent = "Delete";
    button.disabled = false;
  }
});
