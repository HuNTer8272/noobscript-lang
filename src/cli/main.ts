#!/usr/bin/env node
/// <reference types="node" />
import { readFileSync, readSync, writeSync } from "fs";
import { createInterface } from "readline";
import { Worker, isMainThread, workerData } from "worker_threads";
import { Runtime } from "../runtime/runtime";

const USAGE = "Usage: noob [file.noob]   (no file starts the REPL)";

// A tree-walking interpreter uses ~10 JS frames per NoobScript call, so the
// main thread's ~1MB stack caps recursion at ~900 calls. Files run in a
// worker thread with a much larger stack instead.
const WORKER_STACK_MB = 256;

function runFileInWorker(path: string) {
    const worker = new Worker(__filename, {
        workerData: { path },
        resourceLimits: { stackSizeMb: WORKER_STACK_MB },
    });
    worker.on("error", (err) => {
        console.error(err);
        process.exitCode = 1;
    });
    worker.on("exit", (code) => {
        if (code !== 0) process.exitCode = code;
    });
}

// Worker threads forward console output to the main thread asynchronously,
// so an input() prompt could appear after the program already blocked on
// stdin. Writing straight to the file descriptors keeps everything in order.
function writeAll(fd: number, text: string) {
    const buf = Buffer.from(text, "utf8");
    let offset = 0;
    while (offset < buf.length) {
        try {
            offset += writeSync(fd, buf, offset);
        } catch (err: any) {
            if (err.code !== "EAGAIN") throw err; // non-blocking pipe is full: retry
        }
    }
}

// Reads one line from stdin synchronously (input() must block). Returns null at end of input.
function readLineSync(): string | null {
    const bytes: number[] = [];
    const byte = Buffer.alloc(1);
    const decode = () => Buffer.from(bytes).toString("utf8").replace(/\r$/, "");

    for (;;) {
        let n: number;
        try {
            n = readSync(0, byte, 0, 1, null);
        } catch (err: any) {
            if (err.code === "EAGAIN") continue; // non-blocking stdin with no data yet
            if (err.code !== "EOF") throw err;
            n = 0;
        }
        if (n === 0) return bytes.length > 0 ? decode() : null;
        if (byte[0] === 0x0a) return decode();
        bytes.push(byte[0]);
    }
}

function runFile(path: string) {
    let source: string;
    try {
        source = readFileSync(path, "utf8");
    } catch {
        console.error(`Can't open file '${path}'.`);
        process.exitCode = 1;
        return;
    }

    // Strip a UTF-8 BOM (common on Windows) so it isn't lexed as a stray character.
    if (source.charCodeAt(0) === 0xfeff) source = source.slice(1);

    // Use exitCode instead of process.exit() so piped output gets flushed.
    const runtime = new Runtime({
        out: (text) => writeAll(1, text + "\n"),
        err: (text) => writeAll(2, text + "\n"),
        input: (prompt) => {
            writeAll(1, prompt);
            return readLineSync();
        },
    });
    if (!runtime.run(source)) process.exitCode = 1;
}

function runRepl() {
    const runtime = new Runtime(); // shared so variables persist between lines
    const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "noob> " });

    console.log("NoobScript REPL — press Ctrl+C to ragequit.");
    rl.prompt();
    rl.on("line", (line) => {
        if (line.trim() !== "") runtime.run(line);
        rl.prompt();
    });
}

const args = process.argv.slice(2);

if (!isMainThread) {
    runFile(workerData.path);
} else if (args[0] === "-h" || args[0] === "--help") {
    console.log(USAGE);
} else if (args.length > 1 || args[0]?.startsWith("-")) {
    console.error(USAGE);
    process.exitCode = 64; // EX_USAGE
} else if (args.length === 1) {
    runFileInWorker(args[0]);
} else {
    runRepl();
}
