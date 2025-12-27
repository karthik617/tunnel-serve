const net = require("node:net");
const http = require("node:http");
const { v4: uuidv4 } = require("uuid");
const dotenv = require("dotenv");
dotenv.config();

const tunnels = new Map();

// -------------------- Control Server --------------------
const controlServer = net.createServer((tunnelSocket) => {
  tunnelSocket.once("data", (data) => {
    try {
      const msg = data.toString().trim();
      console.log("🔗 Registration received:", msg);

      const [type, targetHost, targetPort] = msg.split(":");
      if (!type || !targetHost || !targetPort) {
        tunnelSocket.write("ERROR: Invalid registration\n");
        return tunnelSocket.end();
      }

      let id = uuidv4().slice(0, 6);
      while (tunnels.has(id)) {
        id = uuidv4().slice(0, 6);
      }
      // const subdomain = `${id}.${targetPort}.${targetHost}`;
      const subdomain = id;

      tunnels.set(subdomain, {
        type,
        controlSocket: tunnelSocket,
        targetHost,
        targetPort,
      });
      console.log(`✅ Tunnel registered: ${subdomain} (${type})`);

      if (type === "TCP") {
        createTcpTunnel(tunnelSocket, subdomain, targetHost, targetPort);
      } else if (type === "HTTP") {
        tunnelSocket.write(
          `URL:http://${subdomain}.${targetHost}:${process.env.PUBLIC_HTTP_PORT}\n`
        );
      } else {
        tunnelSocket.write("ERROR: Unsupported tunnel type\n");
        return tunnelSocket.end();
      }

      tunnelSocket.on("close", () => {
        tunnels.delete(subdomain);
        console.log(`❌ Tunnel closed: ${subdomain}`);
      });

      tunnelSocket.on("error", (err) => {
        tunnels.delete(subdomain);
        console.error(`⚠️ Tunnel error (${subdomain}):`, err.message);
      });
      tunnelSocket.on("end", () => {
        tunnels.delete(subdomain);
        console.log(`❌ Tunnel end: ${subdomain}`);
      });
      tunnelSocket.on("timeout", () => {
        tunnels.delete(subdomain);
        console.log(`❌ Tunnel timeout: ${subdomain}`);
      });
      tunnelSocket.on("data", (data) => {
        console.log("🔗 Tunnel data:", data.toString());
      });
    } catch (err) {
      console.error("🚨 Control server error:", err.message);
      tunnelSocket.end();
    }
  });
});

// -------------------- TCP Tunnel Helper --------------------
function createTcpTunnel(tunnelSocket, subdomain, targetHost, targetPort) {
  let connectionCounter = 0;

  const tcpServer = net.createServer((clientSocket) => {
    const connectionId = ++connectionCounter;

    const relayServer = net.createServer((localSocket) => {
      clientSocket.pipe(localSocket);
      localSocket.pipe(clientSocket);

      const cleanup = () => {
        localSocket.destroy();
        clientSocket.destroy();
        relayServer.close();
      };

      clientSocket.on("close", cleanup);
      localSocket.on("close", cleanup);
      clientSocket.on("error", cleanup);
      localSocket.on("error", cleanup);
    });

    relayServer.listen(0, () => {
      const relayPort = relayServer.address().port;
      tunnelSocket.write(`RELAY ${connectionId} ${relayPort}\n`);
      console.log(`🔄 Relay ${connectionId} → port ${relayPort}`);
    });
  });

  tcpServer.listen(0, () => {
    const publicPort = tcpServer.address().port;

    tunnels.set(subdomain, {
      type: "TCP",
      controlSocket: tunnelSocket,
      publicPort,
      targetHost,
      targetPort,
    });

    tunnelSocket.write(`URL tcp://${process.env.TUNNEL_HOST}:${publicPort}\n`);

    console.log(
      `🌐 TCP tunnel active on ${process.env.TUNNEL_HOST}:${publicPort}`
    );
  });
}

// -------------------- HTTP Public Server (Optional) --------------------
const publicHttp = http.createServer((req, res) => {
  const subdomain = req.headers.host?.split(".")[0];
  const tunnel = tunnels.get(subdomain);

  if (!tunnel || tunnel.type !== "HTTP") {
    res.writeHead(404);
    return res.end("Tunnel not found");
  }

  const connectionId = Date.now() + Math.random();

  const relayServer = net.createServer((relaySocket) => {
    req.socket.pipe(relaySocket);
    relaySocket.pipe(res.socket);

    const cleanup = () => {
      relaySocket.destroy();
      req.socket.destroy();
      relayServer.close();
    };

    relaySocket.on("close", cleanup);
    relaySocket.on("error", cleanup);
  });

  relayServer.listen(0, () => {
    const relayPort = relayServer.address().port;
    tunnel.controlSocket.write(
      `HTTP_RELAY ${connectionId} ${relayPort}\n`
    );
  });
});


module.exports = { controlServer, publicHttp };
