// A proxy in front of Postgres that can lose the reply after a ball is stored:
// the database commits, but the client only sees its connection drop.
import net from 'node:net';

export async function createCommitDropper(databaseUrl) {
  const target = new URL(databaseUrl);
  let armed = false;
  let dropped = 0;

  const server = net.createServer((client) => {
    const postgres = net.connect(Number(target.port), target.hostname);
    let losingReply = false;
    client.on('data', (data) => {
      if (armed && data.includes('INSERT INTO balls')) {
        armed = false;
        losingReply = true;
      }
      postgres.write(data);
    });
    postgres.on('data', (data) => {
      if (!losingReply) return client.write(data);
      dropped += 1; // Postgres has answered, so the commit is done
      client.destroy();
      postgres.destroy();
    });
    for (const [socket, other] of [[client, postgres], [postgres, client]]) {
      socket.on('error', () => {});
      socket.on('close', () => other.destroy());
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const url = new URL(databaseUrl);
  url.hostname = '127.0.0.1';
  url.port = server.address().port;
  return {
    url: url.href,
    dropNextCommitReply() {
      armed = true;
    },
    droppedCount: () => dropped,
    close: () => server.close(),
  };
}
