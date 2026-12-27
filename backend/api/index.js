/**
 * Serverless entry point: the Nest application mounted on a single function.
 *
 * `npm run build` compiles the app to dist/ first, so this file only wires the
 * compiled module into a request handler and reuses the same instance across
 * warm invocations (the database connection is created once, on the first
 * request).
 */
const { NestFactory } = require("@nestjs/core");
const { AppModule } = require("../dist/app.module");
const { configureApp } = require("../dist/app.setup");

let handler;

async function bootstrap() {
    const app = await NestFactory.create(AppModule, { bufferLogs: true });
    configureApp(app);
    await app.init();
    handler = app.getHttpAdapter().getInstance();
    return handler;
}

module.exports = async (req, res) => {
    if (!handler) {
        await bootstrap();
    }
    /*
     * The host rewrites every path onto this one file, so the requested path
     * arrives as the `path` query parameter. Put it back before Nest routes,
     * or every request would be answered as /api/index.js.
     */
    console.log("ACADEMY-URL", req.method, req.url, req.headers["x-vercel-original-path"] || "-");
    const url = req.url || "/";
    const mark = url.indexOf("?");
    if (mark !== -1) {
        const params = new URLSearchParams(url.slice(mark + 1));
        const original = params.get("path");
        if (original !== null) {
            params.delete("path");
            const rest = params.toString();
            req.url = `/${original}${rest ? `?${rest}` : ""}`;
        }
    }
    return handler(req, res);
};

// Deploy marker 1798414021

// Env marker 1798414162

// Env marker 1798414290

// Marker 1798414428

// Marker 1798414586
