import { TokenType, Token } from '../lexer/token';
import {
    Expr, Stmt, Compound,
    BinaryExpr, LogicalExpr, UnaryExpr, CallExpr, SpawnExpr,
    SetExpr, IndexExpr, IndexSetExpr,
    WhileStmt, ForStmt, FunctionDeclStmt, TryStmt, RankStmt
} from '../parser/ast';
import { Environment } from './environment';
import { RuntimeError } from '../errors';
import { NoobCallable } from './callable';

// ── Control-flow signals ─────────────────────
// execute() returns how a statement finished. `gg` (return), `ragequit`
// (break) and `respawn` (continue) propagate up as plain return values,
// which is much cheaper than throwing exceptions to unwind the stack.

const enum Signal {
    Normal,
    Break,
    Continue,
    Return, // value is stashed in Interpreter.returnValue
}

// ── Values ───────────────────────────────────

// `seen` guards against arrays/guild members that contain themselves.
export function stringify(value: any, seen = new Set<object>()): string {
    if (value === null || value === undefined) return 'nihil';

    if (Array.isArray(value) || value instanceof NoobInstance) {
        if (seen.has(value)) return '...';
        seen.add(value);
        try {
            if (Array.isArray(value)) {
                return '[' + value.map((v) => stringify(v, seen)).join(', ') + ']';
            }
            const fields = [...value.fields].map(([k, v]) => `${k}: ${stringify(v, seen)}`);
            return `${value.guild.name} { ${fields.join(', ')} }`;
        } finally {
            seen.delete(value);
        }
    }

    return String(value);
}

export function isTruthy(value: any): boolean {
    if (value === null) return false;
    if (typeof value === 'boolean') return value;
    return true; // 0 and "" are truthy in this design — change if you'd rather match JS/Python
}

// ── User-defined functions ───────────────────

class NoobFunction extends NoobCallable {
    constructor(
        private readonly declaration: FunctionDeclStmt,
        private readonly closure: Environment
    ) {
        super();
    }

    get arity(): number {
        return this.declaration.params.length;
    }

    call(interpreter: Interpreter, args: any[]): any {
        // New scope for this call, chained to where the function was DEFINED
        // (not where it was called from) — this is what makes closures work.
        const env = new Environment(this.closure);

        const params = this.declaration.params;
        for (let i = 0; i < params.length; i++) {
            env.define(params[i].value, args[i], false);
        }

        if (interpreter.executeBlock(this.declaration.body, env) === Signal.Return) {
            return interpreter.takeReturnValue();
        }
        return null; // no explicit gg -> implicit nihil return
    }

    toString(): string {
        return `<queue ${this.declaration.name.value}>`;
    }
}

// ── Guilds (structs) ─────────────────────────

export class NoobGuild {
    constructor(
        public readonly name: string,
        public readonly fields: string[]
    ) {}

    toString(): string {
        return `<guild ${this.name}>`;
    }
}

export class NoobInstance {
    // Insertion order = declaration order, so printing is stable.
    public readonly fields = new Map<string, any>();

    constructor(public readonly guild: NoobGuild, values: any[]) {
        guild.fields.forEach((field, i) => this.fields.set(field, values[i]));
    }

    toString(): string {
        return stringify(this);
    }
}

// ── Interpreter ───────────────────────────────

export class Interpreter {
    private environment: Environment;
    private returnValue: any = null;

    constructor(
        private readonly globals: Environment = new Environment(),
        // Where `chat(...)` writes. Injectable so tests and embedders can capture output.
        private readonly out: (text: string) => void = console.log
    ) {
        this.environment = globals;
    }

    // Runtime errors propagate to the caller (Runtime), which reports them.
    public interpret(statements: Stmt[]) {
        this.environment = this.globals;
        for (const stmt of statements) {
            this.execute(stmt);
        }
    }

    public takeReturnValue(): any {
        const value = this.returnValue;
        this.returnValue = null;
        return value;
    }

    // ── Statement execution ─────────────────

    private execute(stmt: Stmt): Signal {
        switch (stmt.kind) {
            case 'VarDecl': {
                const value = stmt.initializer !== null ? this.evaluate(stmt.initializer) : null;
                this.environment.define(stmt.name.value, value, stmt.isConst);
                return Signal.Normal;
            }
            case 'Print':
                this.out(stringify(this.evaluate(stmt.expression)));
                return Signal.Normal;
            case 'ExpressionStmt':
                this.evaluate(stmt.expression);
                return Signal.Normal;
            case 'Block':
                return stmt.scoped
                    ? this.executeBlock(stmt.statements, new Environment(this.environment))
                    : this.executeStatements(stmt.statements);
            case 'If':
                if (isTruthy(this.evaluate(stmt.condition))) return this.execute(stmt.thenBranch);
                if (stmt.elseBranch !== null) return this.execute(stmt.elseBranch);
                return Signal.Normal;
            case 'While':
                return this.execWhile(stmt);
            case 'For':
                return this.execFor(stmt);
            case 'FunctionDecl':
                this.environment.define(stmt.name.value, new NoobFunction(stmt, this.environment), false);
                return Signal.Normal;
            case 'GuildDecl':
                this.environment.define(
                    stmt.name.value,
                    new NoobGuild(stmt.name.value, stmt.fields.map((f) => f.value)),
                    false
                );
                return Signal.Normal;
            case 'Return':
                this.returnValue = stmt.value !== null ? this.evaluate(stmt.value) : null;
                return Signal.Return;
            case 'Break':
                return Signal.Break;
            case 'Continue':
                return Signal.Continue;
            case 'Try':
                return this.execTry(stmt);
            case 'Rank':
                return this.execRank(stmt);
        }
    }

    private executeStatements(statements: Stmt[]): Signal {
        for (const stmt of statements) {
            const signal = this.execute(stmt);
            if (signal !== Signal.Normal) return signal;
        }
        return Signal.Normal;
    }

    public executeBlock(statements: Stmt[], env: Environment): Signal {
        const previous = this.environment;
        this.environment = env;
        try {
            return this.executeStatements(statements);
        } finally {
            // Always restore the outer scope, even if a runtime error unwinds through here.
            this.environment = previous;
        }
    }

    // `respawn` (Continue) needs no special case: the loop just moves on.
    private execWhile(stmt: WhileStmt): Signal {
        while (isTruthy(this.evaluate(stmt.condition))) {
            const signal = this.execute(stmt.body);
            if (signal === Signal.Break) break;
            if (signal === Signal.Return) return signal;
        }
        return Signal.Normal;
    }

    private execFor(stmt: ForStmt): Signal {
        const previous = this.environment;
        this.environment = new Environment(previous);

        try {
            if (stmt.initializer !== null) this.execute(stmt.initializer);

            while (stmt.condition === null || isTruthy(this.evaluate(stmt.condition))) {
                const signal = this.execute(stmt.body);
                if (signal === Signal.Break) break;
                if (signal === Signal.Return) return signal;
                if (stmt.increment !== null) this.evaluate(stmt.increment);
            }
            return Signal.Normal;
        } finally {
            this.environment = previous;
        }
    }

    // Only NoobScript runtime errors are catchable; interpreter bugs and
    // stack overflows still propagate. The catch variable holds the message.
    private execTry(stmt: TryStmt): Signal {
        try {
            return this.executeBlock(stmt.body, new Environment(this.environment));
        } catch (err) {
            if (!(err instanceof RuntimeError) || stmt.catchBody === null) throw err;
            const env = new Environment(this.environment);
            if (stmt.catchParam !== null) env.define(stmt.catchParam.value, err.message, false);
            return this.executeBlock(stmt.catchBody, env);
        } finally {
            if (stmt.finallyBody !== null) {
                // Calls inside finally reuse returnValue, so keep a pending `gg` value safe.
                const pending = this.returnValue;
                const signal = this.executeBlock(stmt.finallyBody, new Environment(this.environment));
                // A gg/ragequit/respawn inside finally wins, like in JS.
                if (signal !== Signal.Normal) return signal; // eslint-disable-line no-unsafe-finally
                this.returnValue = pending;
            }
        }
    }

    // Runs the first arm with a pattern equal (==) to the subject; no fallthrough.
    private execRank(stmt: RankStmt): Signal {
        const subject = this.evaluate(stmt.subject);
        for (const arm of stmt.arms) {
            if (arm.patterns === null || arm.patterns.some((p) => this.evaluate(p) === subject)) {
                return this.execute(arm.body);
            }
        }
        return Signal.Normal;
    }

    // ── Expression evaluation ────────────────

    private evaluate(expr: Expr): any {
        switch (expr.kind) {
            case 'Literal':
                return expr.value;
            case 'Grouping':
                return this.evaluate(expr.expression);
            case 'Array':
                return expr.elements.map((el) => this.evaluate(el));
            case 'Variable':
                return expr.depth === undefined
                    ? this.globals.get(expr.name)
                    : this.environment.getAt(expr.depth, expr.name);
            case 'Assign': {
                const read = () => expr.depth === undefined
                    ? this.globals.get(expr.name)
                    : this.environment.getAt(expr.depth, expr.name);
                const [stored, result] = this.assignedValue(expr, expr.value, read);
                if (expr.depth === undefined) this.globals.assign(expr.name, stored);
                else this.environment.assignAt(expr.depth, expr.name, stored);
                return result;
            }
            case 'Logical':
                return this.evalLogical(expr);
            case 'Unary':
                return this.evalUnary(expr);
            case 'Binary':
                return this.evalBinary(expr);
            case 'Call':
                return this.evalCall(expr);
            case 'Get': {
                const member = this.memberOf(this.evaluate(expr.object), expr.name);
                return member.fields.get(expr.name.value);
            }
            case 'Set':
                return this.evalSet(expr);
            case 'Index':
                return this.evalIndex(expr);
            case 'IndexSet':
                return this.evalIndexSet(expr);
            case 'Spawn':
                return this.evalSpawn(expr);
        }
    }

    // For `=`, stores the new value. For `+=` and friends, reads the old value
    // first, then applies the operator. Returns [value to store, expression result];
    // they differ only for postfix `x++`, which yields the old value.
    private assignedValue(expr: Compound, value: Expr, read: () => any): [any, any] {
        if (expr.operator === undefined) {
            const v = this.evaluate(value);
            return [v, v];
        }
        const old = read();
        const stored = this.applyBinary(expr.operator, old, this.evaluate(value));
        return [stored, expr.postfix ? old : stored];
    }

    // Short-circuits and returns the deciding operand, like JS.
    private evalLogical(expr: LogicalExpr): any {
        const left = this.evaluate(expr.left);
        if (expr.operator.type === TokenType.OR) {
            if (isTruthy(left)) return left;
        } else if (!isTruthy(left)) {
            return left;
        }
        return this.evaluate(expr.right);
    }

    private evalUnary(expr: UnaryExpr): any {
        const right = this.evaluate(expr.right);

        switch (expr.operator.type) {
            case TokenType.MINUS:
                this.checkNumberOperand(expr.operator, right);
                return -right;
            case TokenType.BANG:
                return !isTruthy(right);
        }

        throw new RuntimeError(expr.operator, `Unknown unary operator.`);
    }

    private evalBinary(expr: BinaryExpr): any {
        const left = this.evaluate(expr.left);
        const right = this.evaluate(expr.right);
        return this.applyBinary(expr.operator, left, right);
    }

    private applyBinary(op: Token, left: any, right: any): any {
        switch (op.type) {
            case TokenType.PLUS:
                // supports both number addition and string concatenation
                if (typeof left === 'number' && typeof right === 'number') return left + right;
                if (typeof left === 'string' || typeof right === 'string') {
                    return stringify(left) + stringify(right);
                }
                throw new RuntimeError(op, `Operands of '${op.value}' must be numbers or strings.`);

            case TokenType.MINUS:
                this.checkNumberOperands(op, left, right);
                return left - right;
            case TokenType.STAR:
                this.checkNumberOperands(op, left, right);
                return left * right;
            case TokenType.SLASH:
                this.checkNumberOperands(op, left, right);
                if (right === 0) throw new RuntimeError(op, `Division by zero.`);
                return left / right;
            case TokenType.PERCENT:
                this.checkNumberOperands(op, left, right);
                if (right === 0) throw new RuntimeError(op, `Modulo by zero.`);
                return left % right;

            case TokenType.GREATER:
                this.checkNumberOperands(op, left, right);
                return left > right;
            case TokenType.GREATER_EQUAL:
                this.checkNumberOperands(op, left, right);
                return left >= right;
            case TokenType.LESS:
                this.checkNumberOperands(op, left, right);
                return left < right;
            case TokenType.LESS_EQUAL:
                this.checkNumberOperands(op, left, right);
                return left <= right;

            // Arrays and guild members compare by identity.
            case TokenType.EQUAL_EQUAL:
                return left === right;
            case TokenType.BANG_EQUAL:
                return left !== right;
        }

        throw new RuntimeError(op, `Unknown binary operator.`);
    }

    private evalCall(expr: CallExpr): any {
        const callee = this.evaluate(expr.callee);

        if (callee instanceof NoobGuild) {
            throw new RuntimeError(
                expr.paren,
                `Use 'spawn ${callee.name}(...)' to create a ${callee.name}.`
            );
        }
        if (!(callee instanceof NoobCallable)) {
            throw new RuntimeError(expr.paren, `Can only call functions (queue), got '${stringify(callee)}'.`);
        }

        const count = expr.args.length;
        if (count < callee.arity || count > callee.maxArity) {
            const expected = callee.arity === callee.maxArity
                ? `${callee.arity}`
                : `${callee.arity} to ${callee.maxArity}`;
            throw new RuntimeError(expr.paren, `${callee} expected ${expected} arguments but got ${count}.`);
        }

        const args = new Array(count);
        for (let i = 0; i < count; i++) {
            args[i] = this.evaluate(expr.args[i]);
        }

        return callee.call(this, args, expr.paren);
    }

    // ── Guild members ───────────────────────

    // Guilds have a fixed set of fields, so a typo like `p.hpp` is an error
    // instead of silently creating a new field.
    private memberOf(object: any, name: Token): NoobInstance {
        if (!(object instanceof NoobInstance)) {
            throw new RuntimeError(name, `Only guild members have fields, got '${stringify(object)}'.`);
        }
        if (!object.fields.has(name.value)) {
            throw new RuntimeError(name, `Guild '${object.guild.name}' has no field '${name.value}'.`);
        }
        return object;
    }

    private evalSet(expr: SetExpr): any {
        const member = this.memberOf(this.evaluate(expr.object), expr.name);
        const field = expr.name.value;
        const [stored, result] = this.assignedValue(expr, expr.value, () => member.fields.get(field));
        member.fields.set(field, stored);
        return result;
    }

    private evalSpawn(expr: SpawnExpr): NoobInstance {
        const guild = this.evaluate(expr.guild);
        if (!(guild instanceof NoobGuild)) {
            throw new RuntimeError(expr.guild.name, `'${expr.guild.name.value}' is not a guild.`);
        }
        if (expr.args.length !== guild.fields.length) {
            throw new RuntimeError(
                expr.keyword,
                `Guild '${guild.name}' has ${guild.fields.length} fields but spawn got ${expr.args.length} values.`
            );
        }
        return new NoobInstance(guild, expr.args.map((arg) => this.evaluate(arg)));
    }

    // ── Arrays ──────────────────────────────

    // Strings can be indexed too (read-only), giving one character.
    private evalIndex(expr: IndexExpr): any {
        const target = this.evaluate(expr.object);
        if (!Array.isArray(target) && typeof target !== 'string') {
            throw new RuntimeError(expr.bracket, `Can only index arrays and strings, got '${stringify(target)}'.`);
        }
        return target[this.checkIndex(expr.bracket, target, this.evaluate(expr.index))];
    }

    private evalIndexSet(expr: IndexSetExpr): any {
        const target = this.evaluate(expr.object);
        if (!Array.isArray(target)) {
            const what = typeof target === 'string' ? "strings can't be changed" : `got '${stringify(target)}'`;
            throw new RuntimeError(expr.bracket, `Can only assign into arrays, ${what}.`);
        }
        const i = this.checkIndex(expr.bracket, target, this.evaluate(expr.index));
        const [stored, result] = this.assignedValue(expr, expr.value, () => target[i]);
        target[i] = stored;
        return result;
    }

    private checkIndex(bracket: Token, target: any[] | string, index: any): number {
        if (!Number.isInteger(index)) {
            throw new RuntimeError(bracket, `Index must be a whole number, got '${stringify(index)}'.`);
        }
        if (index < 0 || index >= target.length) {
            throw new RuntimeError(bracket, `Index ${index} is out of bounds (length ${target.length}).`);
        }
        return index;
    }

    // ── Helpers ───────────────────────────────

    private checkNumberOperand(op: Token, operand: any) {
        if (typeof operand === 'number') return;
        throw new RuntimeError(op, `Operand of '${op.value}' must be a number.`);
    }

    private checkNumberOperands(op: Token, left: any, right: any) {
        if (typeof left === 'number' && typeof right === 'number') return;
        throw new RuntimeError(op, `Operands of '${op.value}' must be numbers.`);
    }
}
