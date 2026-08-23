#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const GITHUB_TOKEN = process.env.GITHUB_PERSONAL_ACCESS_TOKEN;
const GITHUB_API = "https://api.github.com";

if (!GITHUB_TOKEN) {
  console.error(
    "ERRO: defina a variável de ambiente GITHUB_PERSONAL_ACCESS_TOKEN antes de iniciar o servidor."
  );
  process.exit(1);
}

// Helper central para chamadas à API do GitHub
async function githubRequest(
  path: string,
  options: RequestInit = {}
): Promise<any> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "github-mcp-server",
      ...options.headers,
    },
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    throw new Error(
      `GitHub API error ${res.status}: ${data?.message ?? res.statusText}`
    );
  }
  return data;
}

const server = new McpServer({
  name: "github-mcp-server",
  version: "1.0.0",
});

// ---------- Tool: listar repositórios do usuário autenticado ----------
server.tool(
  "list_repos",
  "Lista os repositórios do usuário autenticado no GitHub",
  {
    per_page: z.number().min(1).max(100).default(20).describe(
      "Quantidade de repositórios a retornar (máx 100)"
    ),
    sort: z
      .enum(["created", "updated", "pushed", "full_name"])
      .default("updated")
      .describe("Critério de ordenação"),
  },
  async ({ per_page, sort }) => {
    const repos = await githubRequest(
      `/user/repos?per_page=${per_page}&sort=${sort}`
    );
    const summary = repos.map((r: any) => ({
      name: r.full_name,
      private: r.private,
      stars: r.stargazers_count,
      language: r.language,
      updated_at: r.updated_at,
      url: r.html_url,
    }));
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  }
);

// ---------- Tool: detalhes de um repositório ----------
server.tool(
  "get_repo",
  "Obtém detalhes de um repositório específico",
  {
    owner: z.string().describe("Dono do repositório (usuário ou organização)"),
    repo: z.string().describe("Nome do repositório"),
  },
  async ({ owner, repo }) => {
    const data = await githubRequest(`/repos/${owner}/${repo}`);
    return {
      content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ---------- Tool: listar issues ----------
server.tool(
  "list_issues",
  "Lista issues de um repositório",
  {
    owner: z.string(),
    repo: z.string(),
    state: z.enum(["open", "closed", "all"]).default("open"),
  },
  async ({ owner, repo, state }) => {
    const issues = await githubRequest(
      `/repos/${owner}/${repo}/issues?state=${state}&per_page=30`
    );
    const summary = issues.map((i: any) => ({
      number: i.number,
      title: i.title,
      state: i.state,
      labels: i.labels.map((l: any) => l.name),
      url: i.html_url,
    }));
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  }
);

// ---------- Tool: criar issue ----------
server.tool(
  "create_issue",
  "Cria uma nova issue em um repositório",
  {
    owner: z.string(),
    repo: z.string(),
    title: z.string().describe("Título da issue"),
    body: z.string().optional().describe("Descrição/corpo da issue"),
    labels: z.array(z.string()).optional().describe("Labels a aplicar"),
  },
  async ({ owner, repo, title, body, labels }) => {
    const data = await githubRequest(`/repos/${owner}/${repo}/issues`, {
      method: "POST",
      body: JSON.stringify({ title, body, labels }),
    });
    return {
      content: [
        {
          type: "text",
          text: `Issue criada: ${data.html_url}`,
        },
      ],
    };
  }
);

// ---------- Tool: obter conteúdo de um arquivo ----------
server.tool(
  "get_file_content",
  "Lê o conteúdo de um arquivo em um repositório",
  {
    owner: z.string(),
    repo: z.string(),
    path: z.string().describe("Caminho do arquivo dentro do repositório"),
    ref: z.string().optional().describe("Branch, tag ou commit SHA (opcional)"),
  },
  async ({ owner, repo, path, ref }) => {
    const query = ref ? `?ref=${ref}` : "";
    const data = await githubRequest(
      `/repos/${owner}/${repo}/contents/${path}${query}`
    );
    if (Array.isArray(data)) {
      throw new Error("O caminho informado é um diretório, não um arquivo.");
    }
    const content = Buffer.from(data.content, "base64").toString("utf-8");
    return { content: [{ type: "text", text: content }] };
  }
);

// ---------- Tool: buscar código ----------
server.tool(
  "search_code",
  "Busca código no GitHub usando a sintaxe de busca do GitHub",
  {
    query: z
      .string()
      .describe(
        "Query de busca, ex: 'useState repo:facebook/react' ou 'TODO language:python'"
      ),
  },
  async ({ query }) => {
    const data = await githubRequest(
      `/search/code?q=${encodeURIComponent(query)}&per_page=15`
    );
    const summary = data.items.map((i: any) => ({
      repo: i.repository.full_name,
      path: i.path,
      url: i.html_url,
    }));
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("GitHub MCP server rodando via stdio.");
}

main().catch((err) => {
  console.error("Erro fatal:", err);
  process.exit(1);
});
