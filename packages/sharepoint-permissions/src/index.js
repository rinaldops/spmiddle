/*
 * Permissions of a list or item through the transport contract only.
 * Writes are opt-in (allowWrites), sent once, and never break inheritance
 * implicitly.
 */

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAGES = 50;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function positive(value, name) {
  if (!Number.isSafeInteger(value) || value < 1) throw new TypeError(`${name} deve ser um inteiro positivo.`);
  return value;
}

export function createPermissionsClient({ transport, allowWrites = false } = {}) {
  if (typeof transport?.request !== "function") throw new TypeError("transport.request deve ser uma função.");
  const web = `${transport.webUrl.replace(/\/+$/, "")}/_api/web`;

  function securable({ listId, itemId } = {}) {
    if (typeof listId !== "string" || !GUID.test(listId)) throw new TypeError("listId deve ser um GUID.");
    const list = `${web}/lists(guid'${listId}')`;
    return itemId === undefined ? list : `${list}/items(${positive(itemId, "itemId")})`;
  }

  // The next page must be the same resource of the same web; only the query may change.
  async function all(resource, query) {
    const same = (path) => decodeURIComponent(path).toLowerCase();
    const items = [];
    let path = `${resource}${query}`;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const { data } = await transport.request(path, { method: "GET" });
      const rows = data?.value ?? data?.d?.results;
      if (!Array.isArray(rows)) fail("invalid-response", "O SharePoint não retornou uma coleção.");
      items.push(...rows);
      const next = data["odata.nextLink"] ?? data["@odata.nextLink"] ?? data.d?.__next;
      if (!next) return items;
      const url = new URL(next, "https://relative.invalid");
      const foreignOrigin = globalThis.location?.origin && url.hostname !== "relative.invalid" && url.origin !== globalThis.location.origin;
      if (foreignOrigin || same(url.pathname) !== same(new URL(resource, "https://relative.invalid").pathname)) {
        fail("pagination-invalid", "O link de paginação aponta para outro site ou recurso.");
      }
      path = `${url.pathname}${url.search}`;
    }
    fail("pagination-limit", "A coleção excede o limite de páginas.");
  }

  async function isUnique(resource) {
    const { data } = await transport.request(`${resource}?$select=HasUniqueRoleAssignments`, { method: "GET" });
    const value = (data?.d ?? data)?.HasUniqueRoleAssignments;
    if (typeof value !== "boolean") fail("invalid-response", "O SharePoint não informou o estado da herança.");
    return value;
  }

  function assertWrites() {
    if (allowWrites !== true) fail("acl-writes-disabled", "Alterações de permissões estão desabilitadas.");
  }

  async function post(path) {
    const { status } = await transport.request(path, { method: "POST" });
    return { status };
  }

  async function changeRole(operation, target = {}) {
    assertWrites();
    const resource = securable(target);
    const principalId = positive(target.principalId, "principalId");
    const roleDefId = positive(target.roleDefId, "roleDefId");
    if (!(await isUnique(resource))) {
      fail("inheritance-active", "O objeto herda permissões. Quebre a herança explicitamente antes de alterar.");
    }
    return post(`${resource}/roleassignments/${operation}(principalid=${principalId},roledefid=${roleDefId})`);
  }

  return Object.freeze({
    async getRoleAssignments(target) {
      const resource = securable(target);
      const hasUniqueRoleAssignments = await isUnique(resource);
      const rows = await all(`${resource}/roleassignments`, "?$expand=Member,RoleDefinitionBindings");
      return {
        hasUniqueRoleAssignments,
        assignments: rows.map((row) => ({
          principalId: row.PrincipalId ?? row.Member?.Id,
          title: row.Member?.Title,
          loginName: row.Member?.LoginName,
          principalType: row.Member?.PrincipalType,
          roles: (row.RoleDefinitionBindings?.results ?? row.RoleDefinitionBindings ?? [])
            .map((role) => ({ id: role.Id, name: role.Name, hidden: role.Hidden === true }))
        }))
      };
    },
    async getSiteGroups() {
      const rows = await all(`${web}/sitegroups`, "?$select=Id,Title,Description,OwnerTitle");
      return rows.map((row) => ({ id: row.Id, title: row.Title, description: row.Description ?? "", ownerTitle: row.OwnerTitle ?? "" }));
    },
    async getRoleDefinitions() {
      const rows = await all(`${web}/roledefinitions`, "?$select=Id,Name,Description,Hidden,Order");
      return rows.map((row) => ({ id: row.Id, name: row.Name, description: row.Description ?? "", hidden: row.Hidden === true, order: row.Order }));
    },
    async breakInheritance(target) {
      assertWrites();
      return post(`${securable(target)}/breakroleinheritance(copyRoleAssignments=true,clearSubscopes=false)`);
    },
    assignRole: (target) => changeRole("addroleassignment", target),
    removeRole: (target) => changeRole("removeroleassignment", target)
  });
}
