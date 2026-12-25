import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../server.js';

type TextContent = { type: 'text'; text: string };

/**
 * MCP server unit tests using InMemoryTransport.
 * No subprocess spawning, no PATH dependencies, no running NoteCove instance needed.
 * The notecove tool handler is mocked via NOTECOVE_BIN env var.
 */
describe('MCP server', () => {
  let client: Client;

  beforeEach(async () => {
    // NOTECOVE_BIN set to 'echo' so the passthrough tool returns the args without
    // needing a real notecove binary or a running NoteCove instance.
    process.env.NOTECOVE_BIN = 'echo';

    const server = createMcpServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    client = new Client({ name: 'test-client', version: '1.0.0' });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    delete process.env.NOTECOVE_BIN;
    await client.close();
  });

  it('initializes and advertises the notecove tool', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(1);
    expect(tools[0].name).toBe('notecove');
    expect(tools[0].description).toBeTruthy();
    // project subcommands incl. board configuration must be discoverable (GH #51)
    expect(tools[0].description).toMatch(
      /project\s+- list, show, create, change, archive, restore, board/
    );
    expect(tools[0].description).toContain('["project", "board", "create", "--json-format"]');
    expect(tools[0].inputSchema).toBeDefined();
  });

  it('documents the channel subcommand family and its --since <cursor> polling idiom (gh#131)', async () => {
    const { tools } = await client.listTools();
    expect(tools[0].description).toMatch(/channel\s+- /);
    expect(tools[0].description).toContain('["channel", "messages", "<channel-id>", "--since"');
    expect(tools[0].description).toMatch(/channel.*messages.*--since.*cursor/is);
  });

  it('calls notecove tool and returns output', async () => {
    const result = await client.callTool({
      name: 'notecove',
      arguments: { args: ['task', 'list', '--json'] },
    });

    const content = result.content as TextContent[];
    expect(content).toHaveLength(1);
    expect(content[0]).toMatchObject({ type: 'text' });
    // echo returns the args, so output should contain our args
    expect(content[0].text).toContain('task');
  });

  it('returns isError true when command exits with non-zero status', async () => {
    // Use a binary that will fail - set to a non-existent command
    process.env.NOTECOVE_BIN = '/nonexistent-binary-xyz';

    const result = await client.callTool({
      name: 'notecove',
      arguments: { args: ['task', 'list'] },
    });

    expect(result.isError).toBe(true);
    const content = result.content as TextContent[];
    expect(content[0].text.length).toBeGreaterThan(0);
  });
});
