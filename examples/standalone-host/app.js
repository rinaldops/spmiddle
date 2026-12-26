/*
 * Dependency-free host composition example.
 *
 * The host owns the source configuration and transport.  The link-catalog adapter
 * owns the list contract and returns a UI-independent grouped value.  Nothing
 * in this example needs a browser, a tenant, or a DOM.
 */
import { fileURLToPath } from "node:url";
import { createLinkCatalogService } from "../link-catalog/adapter.js";

const source = Object.freeze({
  key: "link-catalog",
  webUrl: "/sites/example",
  listPath: "lists/getbytitle('LinkCatalog')"
});

const placeholderRecords = Object.freeze([
  {
    Id: 1,
    Title: "Placeholder resource",
    URL: "https://example.test/placeholder-resource",
    Category: "Placeholder category",
    Description: "Placeholder description.",
    IconKey: "placeholder",
    SortOrder: 1,
    OpenInNewWindow: false,
    Active: true
  },
  {
    Id: 2,
    Title: "Another placeholder",
    URL: "https://example.test/another-placeholder",
    Category: "Placeholder category",
    Description: "Another placeholder description.",
    IconKey: "placeholder-alt",
    SortOrder: 2,
    OpenInNewWindow: true,
    Active: true
  },
  {
    Id: 3,
    Title: "Inactive placeholder",
    URL: "https://example.test/inactive-placeholder",
    Category: "Placeholder category",
    Description: "This placeholder is not shown.",
    IconKey: "placeholder-hidden",
    SortOrder: 3,
    OpenInNewWindow: false,
    Active: false
  }
]);

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/** A SharePoint-shaped in-memory transport for the host example. */
export function createMemoryTransport(records = placeholderRecords) {
  const calls = [];
  return Object.freeze({
    webUrl: source.webUrl,
    calls,
    async request(path, options = {}) {
      calls.push({ path, options: { ...options } });
      return { status: 200, etag: null, data: { value: clone(records) } };
    }
  });
}

/**
 * Convert the adapter's grouped service result into data a view can render.
 * This is deliberately pure: it neither creates elements nor mutates input.
 */
export function createRenderModel(groups) {
  if (!Array.isArray(groups)) throw new TypeError("groups deve ser um array.");
  return groups.map(({ category, links }) => ({
    heading: category,
    links: links.map(({ Title, URL, Description, IconKey, OpenInNewWindow }) => ({
      label: Title,
      href: URL,
      description: Description ?? "",
      icon: IconKey ?? null,
      target: OpenInNewWindow ? "_blank" : "_self"
    }))
  }));
}

/** Compose the host-owned transport, adapter service, and pure render model. */
export function createStandaloneHost({ records = placeholderRecords } = {}) {
  const transport = createMemoryTransport(records);
  const service = createLinkCatalogService({ source, client: transport });
  return Object.freeze({
    source,
    transport,
    service,
    async render() {
      return createRenderModel(await service.listGroupedLinks());
    }
  });
}

export async function runExample() {
  const host = createStandaloneHost();
  const model = await host.render();
  const linkCount = model.reduce((total, group) => total + group.links.length, 0);
  return { model, summary: `${model.length} group(s), ${linkCount} link(s)` };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { summary } = await runExample();
  console.log(`Standalone host: ${summary}`);
}
