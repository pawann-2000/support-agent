import { MongoBinary } from "mongodb-memory-server";

// Download the MongoDB binary once, before test files race to fetch it in parallel.
export default async function setup(): Promise<void> {
  await MongoBinary.getPath();
}
