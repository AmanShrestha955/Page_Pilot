
console.log("[PagePilot] content script loaded");

import { extractPage, readSelection } from "./extract-page";
import type {
    ExtensionMessage,
    PageContextResponse,
} from "../messaging/types";

const SELECTION_DEBOUNCE_MS = 150;

let selectionTimer: ReturnType<typeof setTimeout> | undefined;
let lastSentSelection: string | undefined;

chrome.runtime.onMessage.addListener(
    (
        message: ExtensionMessage,
        _sender,
        sendResponse: (r: PageContextResponse) => void
    ) => {
        if (message.type === "GET_PAGE_CONTEXT") {
            try {
                const context = extractPage();
                lastSentSelection = context.selectedText;
                sendResponse({ ok: true, context });
            } catch (e) {
                sendResponse({
                    ok: false,
                    error: e instanceof Error ? e.message : "Extraction failed",
                });
            }
        }

        return false;
    }
);

document.addEventListener("selectionchange", () => {
    if (selectionTimer !== undefined) {
        clearTimeout(selectionTimer);
    }

    selectionTimer = setTimeout(() => {
        const selectedText = readSelection();

        if (selectedText === lastSentSelection) return;

        lastSentSelection = selectedText;

        const message: ExtensionMessage = {
            type: "SELECTION_CHANGED",
            selectedText: selectedText ?? "",
        };

        chrome.runtime.sendMessage(message).catch(() => {
            // The side panel may be closed. The next context request
            // will retrieve the current selection.
        });
    }, SELECTION_DEBOUNCE_MS);
});
