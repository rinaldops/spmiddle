/*
 * Creation and renaming of lists and libraries. There is deliberately no list
 * deletion here.
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEMPLATES = Object.freeze({ list: 100, library: 101 });

function title(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 255 || /[\u0000-\u001F\u007F]/.test(value)) {
    throw new TypeError("title deve ter de 1 a 255 caracteres, sem caracteres de controle.");
  }
  return value.trim();
}

function description(value) {
  if (typeof value !== "string") throw new TypeError("description deve ser um texto.");
  return value;
}

export function createListAdminClient({ transport } = {}) {
  if (typeof transport?.request !== "function") throw new TypeError("transport.request deve ser uma função.");
  const lists = `${transport.webUrl.replace(/\/+$/, "")}/_api/web/lists`;

  return Object.freeze({
    async createList(input = {}) {
      const template = Object.hasOwn(TEMPLATES, input.kind) ? TEMPLATES[input.kind] : undefined;
      if (!template) throw new TypeError("kind deve ser list ou library.");
      const body = { Title: title(input.title), BaseTemplate: template };
      if (input.description !== undefined) body.Description = description(input.description);
      const response = await transport.request(lists, { method: "POST", body });
      const data = response.data?.d ?? response.data;
      if (!data?.Id) {
        const error = new Error("O SharePoint não retornou o Id da lista. Confira o site antes de repetir.");
        error.code = "invalid-response";
        throw error;
      }
      const rootUrl = data.RootFolder?.ServerRelativeUrl;
      return { id: data.Id, title: data.Title, ...(rootUrl ? { rootUrl } : {}), etag: response.etag };
    },

    async updateList(listId, changes = {}, etag) {
      if (typeof listId !== "string" || !GUID.test(listId)) throw new TypeError("listId deve ser um GUID.");
      const body = {};
      if (changes.title !== undefined) body.Title = title(changes.title);
      if (changes.description !== undefined) body.Description = description(changes.description);
      if (!Object.keys(body).length) throw new TypeError("Informe title ou description.");
      // The transport rejects a missing or "*" etag before sending anything.
      const response = await transport.request(`${lists}(guid'${listId}')`, { method: "MERGE", body, etag });
      return { status: response.status, etag: response.etag };
    }
  });
}
