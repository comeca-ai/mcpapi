# MCP BrasilAPI Server

This server exposes the public [BrasilAPI](https://brasilapi.com.br) endpoints as tools compatible with the [Model Context Protocol](https://modelcontextprotocol.io/).

## Pré-requisitos
- Node.js 18 ou superior

## Instalação
```bash
cd servers/brasilapi
npm install
```

## Uso
O servidor utiliza o transporte padrão por STDIO. Execute-o com:
```bash
npm start
```

Cada ferramenta registrada corresponde a um endpoint documentado pela BrasilAPI. As descrições e parâmetros são extraídos automaticamente dos arquivos em `BrasilAPI/pages/docs/doc`.
