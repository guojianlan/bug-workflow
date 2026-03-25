import { LocalService } from "./index.ts";
import { SchedulerService } from "@bugfix/runner";

const localService = new LocalService();
const scheduler = new SchedulerService();

async function main(): Promise<void> {
  await localService.initialize();
  const port = await localService.startHttpServer(Number(process.env.BUGFIX_LOCAL_PORT || 4317));
  await scheduler.start();
  console.log(`Bugfix local service is running at http://127.0.0.1:${port}`);
}

void main();

async function shutdown(): Promise<void> {
  scheduler.stop();
  await localService.stopHttpServer();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown();
});

process.on("SIGTERM", () => {
  void shutdown();
});
