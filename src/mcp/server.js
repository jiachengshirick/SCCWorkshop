import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { makeTools } from './tools.js';

const ok = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }] });
const fail = (e) => ({ isError: true, content: [{ type: 'text', text: `Error (${e.code || 'ERR'}): ${e.message}` }] });

function buildServer({ db, bus, sessionStore }) {
  const tools = makeTools({ db, bus, sessionStore });
  const server = new McpServer({ name: 'voc-bbs', version: '1.0.0' });

  const wrap = (fn) => async (args, extra) => {
    try { return ok(fn(args || {}, extra?.sessionId)); } catch (e) { return fail(e); }
  };

  server.tool(
    'sign_in',
    'Sign in to the Voice-of-Customers board. Two ways: (1) quick — pass just `name` (display name) to join, creating the account if new, no password. (2) verified — pass `username` + `password` to authenticate an existing account (e.g. scca1 / the workshop password); if the username is new it is created with that password. Either way this session is bound to the user.',
    {
      name: z.string().optional().describe('display name for a quick passwordless join, e.g. "Li Wei"'),
      username: z.string().optional().describe('account username for a verified login (use together with password)'),
      password: z.string().optional().describe('password; combined with username/name it verifies an existing account or creates it if new'),
    },
    wrap(tools.sign_in),
  );

  server.tool(
    'whoami',
    'Show who this MCP session is currently signed in as.',
    {},
    wrap(tools.whoami),
  );

  server.tool(
    'list_categories',
    'List the feedback categories with their post counts.',
    {},
    wrap(tools.list_categories),
  );

  server.tool(
    'post_comment',
    'Post feedback to the Voice-of-Customers board. Appears live on the big screen. Requires sign_in first. category is optional and defaults to General. Any language (including Chinese) is supported.',
    {
      body: z.string().describe('the message to post'),
      category: z.string().optional().describe('category key or name; defaults to General'),
      rating: z.number().min(1).max(5).optional(),
      product: z.string().optional(),
      region: z.string().optional(),
      tags: z.array(z.string()).optional(),
      token: z.string().optional().describe('optional explicit session token (alternative to sign_in)'),
    },
    wrap(tools.post_comment),
  );

  server.tool(
    'check_in',
    'Daily check-in for the signed-in user: awards 10 forum points (once per day) and pops the check-in celebration animation on the big screen. Requires sign_in first.',
    { token: z.string().optional() },
    wrap(tools.check_in),
  );

  server.tool(
    'list_recent_comments',
    'List recent feedback, optionally filtered by category.',
    { category: z.string().optional(), limit: z.number().optional() },
    wrap(tools.list_recent_comments),
  );

  server.tool(
    'get_stats',
    'Get Voice-of-Customers dashboard statistics (totals, sentiment, trending tags, regions).',
    {},
    wrap(tools.get_stats),
  );

  return server;
}

export function mountMcp(app, { db, bus, sessionStore }) {
  const transports = new Map(); // sessionId -> transport

  app.post('/mcp', async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    let transport = sessionId ? transports.get(sessionId) : undefined;

    if (!transport && isInitializeRequest(req.body)) {
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => transports.set(id, transport),
      });
      transport.onclose = () => {
        if (transport.sessionId) {
          transports.delete(transport.sessionId);
          sessionStore.delete(transport.sessionId);
        }
      };
      const server = buildServer({ db, bus, sessionStore });
      await server.connect(transport);
    } else if (!transport) {
      return res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Bad Request: no valid mcp-session-id (initialize first)' },
        id: null,
      });
    }

    await transport.handleRequest(req, res, req.body);
  });

  // GET = server-sent events stream; DELETE = explicit session teardown.
  const replay = async (req, res) => {
    const sessionId = req.headers['mcp-session-id'];
    const transport = sessionId ? transports.get(sessionId) : undefined;
    if (!transport) {
      return res.status(400).json({ error: { code: 'NO_SESSION', message: 'unknown or missing mcp-session-id' } });
    }
    await transport.handleRequest(req, res);
  };
  app.get('/mcp', replay);
  app.delete('/mcp', replay);
}
