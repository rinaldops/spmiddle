/*
 * Field reading and explicit field changes. Unlike the provisioning manager,
 * these operations are not additive: deletion is permanent. Writes are sent
 * once through the transport and never retried.
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTERNAL_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
const CONTROL = /[\u0000-\u001F\u007F\uFFFE\uFFFF]/;
const MAX_PAGES = 50;
const TYPES = new Set(["Text", "Note", "Number", "Currency", "Integer", "Boolean", "DateTime",
  "Choice", "MultiChoice", "Lookup", "LookupMulti", "User", "UserMulti", "URL"]);
const DEF_KEYS = new Set(["internalName", "title", "description", "type", "required", "choices",
  "lookup", "defaultValue", "richText", "multiple"]);
const CHANGE_KEYS = new Set(["title", "description", "required", "choices"]);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function guid(value, name) {
  if (typeof value !== "string" || !GUID.test(value)) throw new TypeError(`${name} deve ser um GUID.`);
  return value;
}

function text(value, name, { empty = false } = {}) {
  if (typeof value !== "string" || (!empty && !value.trim())) throw new TypeError(`${name} deve ser um texto${empty ? "" : " não vazio"}.`);
  if (CONTROL.test(value)) throw new TypeError(`${name} contém caracteres de controle.`);
  return value;
}

function flag(value, name) {
  if (value !== undefined && typeof value !== "boolean") throw new TypeError(`${name} deve ser booleano.`);
  return value === true;
}

function choiceList(value) {
  if (!Array.isArray(value) || !value.length) throw new TypeError("choices deve ser uma lista não vazia.");
  const choices = value.map((choice) => text(choice, "choices"));
  if (new Set(choices).size !== choices.length) throw new TypeError("choices não pode conter duplicatas.");
  return choices;
}

function xml(value) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function braceless(value) {
  return value ? String(value).replace(/[{}]/g, "") : null;
}

function normalize(raw, etag) {
  const type = raw.TypeAsString;
  const choices = raw.Choices?.results ?? raw.Choices;
  return {
    id: raw.Id,
    internalName: raw.InternalName,
    title: raw.Title,
    description: raw.Description ?? "",
    type,
    typeKind: raw.FieldTypeKind,
    required: raw.Required === true,
    readOnly: raw.ReadOnlyField === true,
    hidden: raw.Hidden === true,
    sealed: raw.Sealed === true,
    canBeDeleted: raw.CanBeDeleted === true,
    fromBaseType: raw.FromBaseType === true,
    choices: Array.isArray(choices) ? choices.slice() : null,
    lookup: type === "Lookup" || type === "LookupMulti" ? {
      listId: braceless(raw.LookupList),
      webId: braceless(raw.LookupWebId),
      fieldInternalName: raw.LookupField,
      multiple: raw.AllowMultipleValues === true || type === "LookupMulti"
    } : null,
    schemaXml: raw.SchemaXml,
    defaultValue: raw.DefaultValue ?? null,
    etag: etag ?? raw["odata.etag"] ?? raw.__metadata?.etag ?? null
  };
}

function schemaXml(def) {
  if (!def || typeof def !== "object") throw new TypeError("def deve ser um objeto.");
  for (const key of Object.keys(def)) if (!DEF_KEYS.has(key)) throw new TypeError(`Propriedade de campo não suportada: ${key}.`);
  if (typeof def.internalName !== "string" || !INTERNAL_NAME.test(def.internalName)) throw new TypeError("internalName inválido.");
  if (!TYPES.has(def.type)) throw new TypeError("Tipo de campo não suportado.");

  let type = def.type;
  const multiple = flag(def.multiple, "multiple") || flag(def.lookup?.multiple, "lookup.multiple");
  if (multiple) {
    if (type === "Lookup" || type === "User") type += "Multi";
    else if (type !== "LookupMulti" && type !== "UserMulti") throw new TypeError("multiple só se aplica a Lookup e User.");
  }
  const isLookup = type === "Lookup" || type === "LookupMulti";
  const isChoice = type === "Choice" || type === "MultiChoice";
  if (!isLookup && def.lookup !== undefined) throw new TypeError("lookup só se aplica a Lookup.");
  if (!isChoice && def.choices !== undefined) throw new TypeError("choices só se aplica a Choice e MultiChoice.");
  if (type !== "Note" && def.richText !== undefined) throw new TypeError("richText só se aplica a Note.");

  const attributes = {
    Type: type, Name: def.internalName, StaticName: def.internalName,
    DisplayName: text(def.title, "title"),
    Required: flag(def.required, "required") ? "TRUE" : "FALSE"
  };
  if (def.description !== undefined) attributes.Description = text(def.description, "description", { empty: true });
  if (type === "Note") attributes.RichText = flag(def.richText, "richText") ? "TRUE" : "FALSE";
  if (type === "LookupMulti" || type === "UserMulti") attributes.Mult = "TRUE";
  if (isLookup) {
    attributes.List = `{${guid(def.lookup?.listId, "lookup.listId")}}`;
    const show = def.lookup.fieldInternalName;
    if (typeof show !== "string" || !INTERNAL_NAME.test(show)) throw new TypeError("lookup.fieldInternalName inválido.");
    attributes.ShowField = show;
  }

  let children = "";
  if (def.defaultValue !== undefined) {
    let value = def.defaultValue;
    if (isLookup) throw new TypeError("defaultValue não se aplica a Lookup.");
    if (typeof value === "boolean") value = value ? "1" : "0";
    else if (Number.isFinite(value)) value = String(value);
    children += `<Default>${xml(text(value, "defaultValue", { empty: true }))}</Default>`;
  }
  if (isChoice) {
    children += `<CHOICES>${choiceList(def.choices).map((choice) => `<CHOICE>${xml(choice)}</CHOICE>`).join("")}</CHOICES>`;
  }
  const head = Object.entries(attributes).map(([name, value]) => `${name}="${xml(value)}"`).join(" ");
  return `<Field ${head}>${children}</Field>`;
}

export function createFieldClient({ transport, listId } = {}) {
  if (typeof transport?.request !== "function") throw new TypeError("transport.request deve ser uma função.");
  const fields = `${transport.webUrl.replace(/\/+$/, "")}/_api/web/lists(guid'${guid(listId, "listId")}')/fields`;
  const fieldPath = (id) => `${fields}(guid'${guid(id, "field.id")}')`;

  // Re-reads right before a write. SharePoint often returns no ETag for fields,
  // so schemaXml is the comparison and "*" the fallback (ADR 0007).
  async function reread(field, signal) {
    const response = await transport.request(fieldPath(field.id), { method: "GET", signal });
    const current = normalize(response.data?.d ?? response.data ?? {}, response.etag);
    if (!field.schemaXml || current.schemaXml !== field.schemaXml) {
      fail("concurrency-conflict", "O campo foi alterado desde a leitura. Leia novamente antes de gravar.");
    }
    return current;
  }

  function precondition(current) {
    return current.etag ? { etag: current.etag } : { etag: "*", allowWildcardEtag: true };
  }

  function assertEditable(field) {
    if (field.readOnly || field.sealed) fail("field-protected", "Campo somente leitura ou selado não pode ser alterado.");
  }

  function assertDeletable(field) {
    assertEditable(field);
    if (field.internalName === "Title" || field.fromBaseType || field.hidden || field.canBeDeleted === false) {
      fail("field-protected", "Este campo não pode ser excluído.");
    }
  }

  return Object.freeze({
    async getFields() {
      const same = (path) => decodeURIComponent(path).toLowerCase();
      const result = [];
      let path = fields;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { data } = await transport.request(path, { method: "GET" });
        const rows = data?.value ?? data?.d?.results;
        if (!Array.isArray(rows)) fail("invalid-response", "O SharePoint não retornou uma coleção.");
        result.push(...rows.map((row) => normalize(row)));
        const next = data["odata.nextLink"] ?? data["@odata.nextLink"] ?? data.d?.__next;
        if (!next) return result;
        const url = new URL(next, "https://relative.invalid");
        const foreignOrigin = globalThis.location?.origin && url.hostname !== "relative.invalid" && url.origin !== globalThis.location.origin;
        if (foreignOrigin || same(url.pathname) !== same(new URL(fields, "https://relative.invalid").pathname)) {
          fail("pagination-invalid", "O link de paginação aponta para outro site ou recurso.");
        }
        path = `${url.pathname}${url.search}`;
      }
      fail("pagination-limit", "A coleção excede o limite de páginas.");
    },

    async createField(def) {
      // Options 8 = AddFieldInternalNameHint: keeps Name as the internal name.
      const body = { parameters: { SchemaXml: schemaXml(def), Options: 8 } };
      const response = await transport.request(`${fields}/createfieldasxml`, { method: "POST", body });
      return normalize(response.data?.d ?? response.data ?? {}, response.etag);
    },

    async updateField(field, changes, { signal } = {}) {
      const keys = Object.keys(changes ?? {});
      if (!keys.length || keys.some((key) => !CHANGE_KEYS.has(key))) {
        throw new TypeError("changes aceita somente title, description, required e choices.");
      }
      const body = {};
      if (changes.title !== undefined) body.Title = text(changes.title, "title");
      if (changes.description !== undefined) body.Description = text(changes.description, "description", { empty: true });
      if (changes.required !== undefined) body.Required = flag(changes.required, "required");
      if (changes.choices !== undefined) {
        if (field.type !== "Choice" && field.type !== "MultiChoice") throw new TypeError("choices só se aplica a Choice e MultiChoice.");
        // Confirmed on a tenant: with nometadata bodies __metadata is rejected (400) and a plain array is accepted.
        body.Choices = choiceList(changes.choices);
      }
      assertEditable(field);
      const current = await reread(field, signal);
      assertEditable(current);
      const { status, etag } = await transport.request(fieldPath(field.id), { method: "MERGE", body, signal, ...precondition(current) });
      return { status, etag };
    },

    async deleteField(field, { confirmInternalName } = {}) {
      if (!field?.internalName || confirmInternalName !== field.internalName) {
        fail("confirmation-required", "Informe confirmInternalName igual ao nome interno do campo. A exclusão é permanente.");
      }
      assertDeletable(field);
      const current = await reread(field);
      if (current.internalName !== confirmInternalName) fail("concurrency-conflict", "O nome interno não confere com o campo atual.");
      assertDeletable(current);
      const { status } = await transport.request(fieldPath(field.id), { method: "DELETE", ...precondition(current) });
      return { status };
    }
  });
}

const SCHEMA_TYPES = Object.freeze({
  Text: "Text", Note: "MultilineText", Number: "Number", Currency: "Currency", Integer: "Integer",
  Boolean: "Boolean", DateTime: "DateTime", Choice: "Choice", Lookup: "Lookup", User: "User", URL: "URL"
});

/*
 * Schemas carry a logical listKey, never a list GUID, so a Lookup is only
 * convertible when the caller says which key the looked-up list has.
 */
export function toSchemaField(field, { lookupListKey } = {}) {
  const type = SCHEMA_TYPES[field.type];
  if (!type) return { unsupported: `Tipo sem representação no schema: ${field.type}.` };
  const result = { internalName: field.internalName, type, required: field.required };
  if (field.title) result.displayName = field.title;
  if (type === "Choice") {
    if (!field.choices?.length) return { unsupported: "Choice sem opções." };
    result.choices = field.choices.slice();
  }
  if (type === "Lookup") {
    if (field.lookup?.multiple) return { unsupported: "Lookup múltiplo não tem representação no schema." };
    if (!lookupListKey) return { unsupported: "Lookup exige lookupListKey (chave lógica da lista de origem)." };
    result.lookup = { listKey: lookupListKey, fieldInternalName: field.lookup?.fieldInternalName || "Title" };
  }
  if (field.defaultValue !== null && field.defaultValue !== "") result.defaultValue = field.defaultValue;
  return result;
}
