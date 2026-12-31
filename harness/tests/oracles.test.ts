import { describe, expect, test } from "bun:test";
import {
  oracleBinaryTrees,
  oracleChecksum,
  oracleNQueens,
  oracleRecordParse,
  oracleStreamTriad,
} from "../src/oracles.ts";

describe("independent kernel oracles", () => {
  test("n-queens matches the known solution counts", () => {
    expect(oracleNQueens(1)).toBe("0x0000000000000001");
    expect(oracleNQueens(4)).toBe("0x0000000000000002");
    expect(oracleNQueens(8)).toBe("0x000000000000005c");
    expect(oracleNQueens(14)).toBe("0x000000000005941c");
  });

  test("binary trees agree with the native checksum vector", () => {
    expect(oracleBinaryTrees(1)).toBe("0xe6c2c90cb2be5163");
    expect(oracleBinaryTrees(2)).toBe("0x99859210b89ba2c6");
  });

  test("stream triad matches the native hot-loop checksum vector", () => {
    expect(oracleStreamTriad(100_003)).toBe("0xa3b8fb0bbec52237");
  });

  test("record parse matches the native ASCII buffer checksum vector", () => {
    expect(oracleRecordParse(10_000)).toBe("0x00002dc4d51be631");
  });

  test("oracles exist only for the new kernels", () => {
    expect(oracleChecksum("matmul", 8)).toBeUndefined();
    expect(oracleChecksum("record-parse", 10_000)).toBe("0x00002dc4d51be631");
  });
});
