import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const server = new McpServer(
  {
    name: "brasilapi",
    version: "0.1.0",
  },
  {
    instructions:
      "Use these tools to consult public data from BrasilAPI (https://brasilapi.com.br). " +
      "Each tool mirrors an HTTP endpoint and accepts the same parameters.\n" +
      "Parameters follow the BrasilAPI documentation when available.",
  }
);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const docsDirectory = path.resolve(
  __dirname,
  "../../../BrasilAPI/pages/docs/doc"
);

function stripHtml(value = "") {
  return value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function normalizeToolName(method, route) {
  const cleaned = route
    .replace(/^\//, "")
    .replace(/[{}]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const methodPart = method.toLowerCase();
  return ["brasilapi", methodPart, cleaned || "root"].join("_");
}

function buildParameterSchema(parameters = []) {
  const shape = {};
  const meta = [];

  for (const parameter of parameters) {
    const { name, required, description, schema = {} } = parameter;
    const info = {
      name,
      in: parameter.in || "query",
      required: Boolean(required),
      schema,
    };

    const descriptionParts = [];
    if (description) {
      descriptionParts.push(stripHtml(description));
    }
    if (schema.type) {
      descriptionParts.push(`Tipo esperado: ${schema.type}.`);
    }
    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      descriptionParts.push(`Valores aceitos: ${schema.enum.join(", ")}.`);
    }
    if (schema.pattern) {
      descriptionParts.push(`Regex esperado: ${schema.pattern}.`);
    }

    let field;
    switch (schema.type) {
      case "integer":
      case "number": {
        field = z
          .union([z.number(), z.string()])
          .transform((value) =>
            typeof value === "number" ? value : Number(value)
          )
          .refine((value) => !Number.isNaN(value), {
            message: `O parâmetro ${name} deve ser numérico.`,
          })
          .transform((value) => value.toString());
        break;
      }
      case "boolean": {
        field = z
          .union([z.boolean(), z.string()])
          .transform((value) =>
            typeof value === "boolean"
              ? value
              : value.toLowerCase() === "true"
          )
          .transform((value) => (value ? "true" : "false"));
        break;
      }
      case "array": {
        if (schema.items?.type === "integer" || schema.items?.type === "number") {
          field = z
            .array(z.union([z.number(), z.string()]))
            .transform((values) =>
              values.map((value) =>
                typeof value === "number" ? value : Number(value)
              )
            )
            .transform((values) => values.map((value) => value.toString()));
        } else {
          field = z.array(z.any()).transform((values) =>
            values.map((value) => value.toString())
          );
        }
        break;
      }
      default: {
        field = z.string();
      }
    }

    if (descriptionParts.length > 0) {
      field = field.describe(descriptionParts.join(" \n\n"));
    }

    if (!required) {
      field = field.optional();
    }

    shape[name] = field;
    meta.push(info);
  }

  return { shape, meta };
}

function buildToolDescription({ summary, description, tags = [] }, tagDetails) {
  const parts = [];
  if (summary) {
    parts.push(stripHtml(summary));
  }
  if (description) {
    parts.push(stripHtml(description));
  }

  const normalizedTags = tags
    .map((tag) => {
      if (tagDetails[tag]) {
        return `${tag}: ${stripHtml(tagDetails[tag])}`;
      }
      return tag;
    })
    .filter(Boolean);

  if (normalizedTags.length > 0) {
    parts.push(`Tags: ${normalizedTags.join("; ")}`);
  }

  return parts.join("\n\n");
}

function extractTagDescriptions(document) {
  const result = {};
  if (!Array.isArray(document?.tags)) {
    return result;
  }

  for (const tag of document.tags) {
    if (tag?.name) {
      result[tag.name] = tag.description || "";
    }
  }

  return result;
}

async function loadEndpointDefinitions() {
  const entries = await fs.readdir(docsDirectory, { withFileTypes: true });
  const definitions = new Map();

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }

    const filePath = path.join(docsDirectory, entry.name);
    const content = await fs.readFile(filePath, "utf-8");

    try {
      const document = JSON.parse(content);
      const tagDescriptions = extractTagDescriptions(document);

      for (const [route, methods] of Object.entries(document.paths || {})) {
        for (const [method, details] of Object.entries(methods || {})) {
          const key = `${method.toUpperCase()} ${route}`;
          if (definitions.has(key)) {
            continue;
          }

          const { shape, meta } = buildParameterSchema(details.parameters || []);
          definitions.set(key, {
            method: method.toUpperCase(),
            route,
            params: meta,
            schema: shape,
            description: buildToolDescription(details, tagDescriptions),
            summary: details.summary ? stripHtml(details.summary) : undefined,
            tags: details.tags || [],
            source: entry.name,
          });
        }
      }
    } catch (error) {
      console.warn(`Não foi possível carregar ${filePath}:`, error);
    }
  }

  return Array.from(definitions.values());
}

function buildRequestUrl(route, paramsMeta, args = {}) {
  let finalPath = route;
  const search = new URLSearchParams();

  for (const parameter of paramsMeta) {
    const value = args[parameter.name];
    if (value === undefined || value === null || value === "") {
      continue;
    }

    if (parameter.in === "path") {
      const replacement = Array.isArray(value)
        ? value.map((item) => encodeURIComponent(item)).join(",")
        : encodeURIComponent(value);
      finalPath = finalPath.replace(`{${parameter.name}}`, replacement);
    } else {
      if (Array.isArray(value)) {
        for (const item of value) {
          search.append(parameter.name, item.toString());
        }
      } else {
        search.append(parameter.name, value.toString());
      }
    }
  }

  const baseUrl = new URL(`https://brasilapi.com.br/api${finalPath}`);
  for (const [key, value] of search) {
    baseUrl.searchParams.append(key, value);
  }

  return baseUrl;
}

function formatResult(result, source) {
  if (typeof result === "string") {
    return result;
  }
  try {
    return JSON.stringify(result, null, 2);
  } catch (error) {
    return `Não foi possível formatar a resposta como JSON.\nFonte: ${source}`;
  }
}

async function registerTools() {
  const endpoints = await loadEndpointDefinitions();

  for (const endpoint of endpoints) {
    const toolName = normalizeToolName(endpoint.method, endpoint.route);
    const config = {
      title: endpoint.summary,
      description:
        endpoint.description ||
        `Consulta ${endpoint.method} para ${endpoint.route} na BrasilAPI.`,
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      _meta: {
        route: endpoint.route,
        method: endpoint.method,
        source: endpoint.source,
        tags: endpoint.tags,
      },
    };

    if (Object.keys(endpoint.schema).length > 0) {
      config.inputSchema = endpoint.schema;
    }

    server.registerTool(toolName, config, async (args = {}) => {
      try {
        const url = buildRequestUrl(endpoint.route, endpoint.params, args);
        const response = await fetch(url, {
          method: endpoint.method,
          headers: {
            Accept: "application/json, text/plain; charset=utf-8",
          },
        });

        const contentType = response.headers.get("content-type") || "";
        let payload;
        if (contentType.includes("application/json")) {
          payload = await response.json();
        } else {
          payload = await response.text();
        }

        if (!response.ok) {
          const message = formatResult(payload, endpoint.source);
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: `Erro ${response.status} ao consultar ${url.toString()}\n${message}`,
              },
            ],
          };
        }

        const body = formatResult(payload, endpoint.source);
        return {
          content: [
            {
              type: "text",
              text: `URL: ${url.toString()}\nFonte: ${endpoint.source}\n\n${body}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Falha ao chamar ${endpoint.method} ${endpoint.route}: ${message}`,
            },
          ],
        };
      }
    });
  }
}

async function main() {
  await registerTools();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Servidor MCP BrasilAPI iniciado.");
}

main().catch((error) => {
  console.error("Erro fatal no servidor MCP BrasilAPI:", error);
  process.exit(1);
});
