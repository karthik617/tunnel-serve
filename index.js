const dotenv = require("dotenv");
dotenv.config();
const { controlServer, publicHttp } = require("./tunnel");

controlServer.listen(process.env.TUNNEL_PORT || 9001, () => {
  console.log(`🛡 Control server listening on port ${process.env.TUNNEL_PORT || 9001}`);
});

publicHttp.listen(process.env.PUBLIC_HTTP_PORT || 80, () => {
    console.log(`🌍 HTTP public server on port ${process.env.PUBLIC_HTTP_PORT || 80}`);
});
