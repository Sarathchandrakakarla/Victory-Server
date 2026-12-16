const express = require("express");
const { createProxyMiddleware } = require("http-proxy-middleware");

const app = express();

// Route all PDF requests to your existing app (3000)
app.use("/generateapplicationpdf", (req, res, next) => {
  const school = req.query.school;

  let target = "http://127.0.0.1:3000";

  if (school === "futuregen") {
    target = "http://127.0.0.1:3001";
  }

  return createProxyMiddleware({
    target,
    pathRewrite: (path, req) => {
      return "/generateapplicationpdf";
    },
    changeOrigin: true,
  })(req, res, next);
});

app.listen(80, "0.0.0.0", () => {
  console.log("Gateway running on port 80");
});
