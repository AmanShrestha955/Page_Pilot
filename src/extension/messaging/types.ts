import type { PageContext } from "../../core/types/ai";

export type ExtensionMessage =
    | { type: "GET_PAGE_CONTEXT" }
    | { type: "SELECTION_CHANGED"; selectedText: string };

export type SelectionChangedMessage = {
    type: "SELECTION_CHANGED";
    selectedText: string;
};

export type PageContextResponse =
    | { ok: true; context: PageContext }
    | { ok: false; error: string };
