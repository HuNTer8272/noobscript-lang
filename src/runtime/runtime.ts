import { Environment } from '../interpreter/environment';
import { Interpreter, stringify } from '../interpreter/interpreter';
import { NativeFunction } from '../interpreter/callable';
import { Resolver } from '../interpreter/resolver';
import { Lexer } from '../lexer/lexer';
import { Parser } from '../parser/parser';
import { NoobError } from '../errors';

// ── Native functions ─────────────────────────
// These are the "standard library" — built-ins that aren't
// written in NoobScript itself, just plain TS.

function createGlobals(readLine: RuntimeIO['input']): Environment {
    const globals = new Environment();
    const native = (name: string, arity: number, fn: (args: any[]) => any, optionalArgs = 0) =>
        globals.define(name, new NativeFunction(arity, fn, name, optionalArgs), true);

    const expectNumber = (fn: string, val: any): number => {
        if (typeof val !== 'number') throw new Error(`${fn}() expects a number, got '${stringify(val)}'.`);
        return val;
    };
    const expectString = (fn: string, val: any): string => {
        if (typeof val !== 'string') throw new Error(`${fn}() expects a string, got '${stringify(val)}'.`);
        return val;
    };
    const expectArray = (fn: string, val: any): any[] => {
        if (!Array.isArray(val)) throw new Error(`${fn}() expects an array, got '${stringify(val)}'.`);
        return val;
    };

    native('clock', 0, () => Date.now() / 1000);

    native('len', 1, ([val]) => {
        if (typeof val === 'string' || Array.isArray(val)) return val.length;
        throw new Error('len() expects a string or array.');
    });

    native('rng', 2, ([min, max]) => {
        if (!Number.isInteger(min) || !Number.isInteger(max)) {
            throw new Error('rng() expects two whole numbers.');
        }
        if (min > max) throw new Error(`rng() needs min <= max, got ${min} and ${max}.`);
        return Math.floor(Math.random() * (max - min + 1)) + min;
    });

    native('str', 1, ([val]) => stringify(val));

    native('num', 1, ([val]) => {
        const n = typeof val === 'string' && val.trim() !== '' ? Number(val) : val;
        if (typeof n !== 'number' || !Number.isFinite(n)) {
            throw new Error(`num() can't convert '${stringify(val)}' to a number.`);
        }
        return n;
    });

    // ── arrays ──
    native('push', 2, ([arr, val]) => expectArray('push', arr).push(val)); // returns the new length
    native('pop', 1, ([arr]) => {
        const items = expectArray('pop', arr);
        if (items.length === 0) throw new Error("pop() can't take from an empty array.");
        return items.pop();
    });

    // ── math ──
    native('floor', 1, ([val]) => Math.floor(expectNumber('floor', val)));
    native('abs', 1, ([val]) => Math.abs(expectNumber('abs', val)));

    // ── strings ──
    native('upper', 1, ([val]) => expectString('upper', val).toUpperCase());
    native('lower', 1, ([val]) => expectString('lower', val).toLowerCase());

    // input() / input("prompt"): one line of text, or nihil at end of input.
    native('input', 0, ([prompt]) => {
        if (readLine === undefined) throw new Error("input() isn't available here.");
        return readLine(prompt === undefined ? '' : stringify(prompt));
    }, 1);

    return globals;
}

// ── Runtime orchestrator ─────────────────────
// Wires lexer -> parser -> resolver -> interpreter together and owns
// the globals so a REPL can reuse the same environment across inputs.

export interface RuntimeIO {
    out?: (text: string) => void; // program output (`chat`)
    err?: (text: string) => void; // error reports
    // Backs input(): shows the prompt and returns one line, or null at end of input.
    // Left out, input() is a runtime error (e.g. in the REPL, which owns stdin).
    input?: (prompt: string) => string | null;
}

export class Runtime {
    private readonly interpreter: Interpreter;
    private readonly err: (text: string) => void;

    constructor({ out = console.log, err = console.error, input }: RuntimeIO = {}) {
        this.interpreter = new Interpreter(createGlobals(input), out);
        this.err = err;
    }

    // Runs a full source string end-to-end. Returns false if any error was reported.
    public run(source: string): boolean {
        const lexer = new Lexer(source);
        const tokens = lexer.tokenize();
        // Lexer errors usually cause follow-on parse errors, so report them alone.
        if (lexer.errors.length > 0) return this.report(lexer.errors);

        const parser = new Parser(tokens);
        const statements = parser.parse();
        if (parser.errors.length > 0) return this.report(parser.errors);

        const resolver = new Resolver();
        resolver.resolve(statements);
        if (resolver.errors.length > 0) return this.report(resolver.errors);

        try {
            this.interpreter.interpret(statements);
            return true;
        } catch (err) {
            if (err instanceof NoobError) return this.report([err]);
            if (err instanceof RangeError && /call stack/i.test(err.message)) {
                this.err('Runtime error: Stack overflow — a queue (function) recursed too deeply.');
                return false;
            }
            throw err; // a bug in the interpreter itself
        }
    }

    private report(errors: NoobError[]): false {
        for (const error of errors) this.err(error.format());
        return false;
    }
}
