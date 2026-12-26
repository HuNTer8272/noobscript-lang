import { Token, TokenType } from '../lexer/token';
import { NoobError } from '../errors';
import {
    Expr, Stmt,
    VarDeclStmt, PrintStmt, ExpressionStmt, IfStmt, WhileStmt, ForStmt,
    FunctionDeclStmt, GuildDeclStmt, ReturnStmt, BreakStmt, ContinueStmt,
    TryStmt, RankStmt, RankArm, CallExpr
} from './ast';

class ParseError extends Error {}

// `x += 1` applies the matching arithmetic operator to the old value.
const COMPOUND_OPS = new Map<TokenType, { type: TokenType; value: string }>([
    [TokenType.PLUS_EQUAL, { type: TokenType.PLUS, value: '+=' }],
    [TokenType.MINUS_EQUAL, { type: TokenType.MINUS, value: '-=' }],
    [TokenType.STAR_EQUAL, { type: TokenType.STAR, value: '*=' }],
    [TokenType.SLASH_EQUAL, { type: TokenType.SLASH, value: '/=' }],
    [TokenType.PERCENT_EQUAL, { type: TokenType.PERCENT, value: '%=' }],
]);

export class Parser {
    private pos = 0;
    public readonly errors: NoobError[] = [];

    constructor(private readonly tokens: Token[]) {}

    // ── Entry point ──────────────────────────

    public parse(): Stmt[] {
        const statements: Stmt[] = [];
        while (!this.isAtEnd()) {
            const stmt = this.declaration();
            if (stmt !== null) statements.push(stmt);
        }
        return statements;
    }

    // ── Core helpers ─────────────────────────

    private peek(): Token {
        return this.tokens[this.pos];
    }

    private previous(): Token {
        return this.tokens[this.pos - 1];
    }

    private isAtEnd(): boolean {
        return this.peek().type === TokenType.EOF;
    }

    private advance(): Token {
        if (!this.isAtEnd()) this.pos++;
        return this.previous();
    }

    private check(type: TokenType): boolean {
        return this.peek().type === type;
    }

    private match(...types: TokenType[]): boolean {
        for (const type of types) {
            if (this.check(type)) {
                this.advance();
                return true;
            }
        }
        return false;
    }

    private consume(type: TokenType, message: string): Token {
        if (this.check(type)) return this.advance();
        throw this.error(this.peek(), message);
    }

    // Records the error and returns an exception the caller can throw
    // to unwind back to declaration(), which then resynchronizes.
    private error(token: Token, message: string): ParseError {
        const where = token.type === TokenType.EOF ? 'at end' : `at '${token.value}'`;
        this.errors.push(new NoobError('Syntax', token.line, `${where}: ${message}`));
        return new ParseError(message);
    }

    // Skip tokens until we're at a likely statement boundary,
    // so one bad statement doesn't cascade into a wall of errors.
    private synchronize() {
        this.advance();
        while (!this.isAtEnd()) {
            if (this.previous().type === TokenType.SEMICOLON) return;

            switch (this.peek().type) {
                case TokenType.VIBE:
                case TokenType.LOCKEDIN:
                case TokenType.QUEUE:
                case TokenType.GUILD:
                case TokenType.SKILLCHECK:
                case TokenType.GRIND:
                case TokenType.FARM:
                case TokenType.GG:
                case TokenType.RAGEQUIT:
                case TokenType.RESPAWN:
                case TokenType.TRY:
                case TokenType.RANK:
                case TokenType.CHAT:
                    return;
            }

            this.advance();
        }
    }

    // ── Declarations ─────────────────────────

    private declaration(): Stmt | null {
        try {
            if (this.match(TokenType.VIBE, TokenType.LOCKEDIN)) return this.varDeclaration();
            if (this.match(TokenType.QUEUE)) return this.functionDeclaration();
            if (this.match(TokenType.GUILD)) return this.guildDeclaration();
            return this.statement();
        } catch (err) {
            if (!(err instanceof ParseError)) throw err;
            this.synchronize();
            return null;
        }
    }

    private varDeclaration(): VarDeclStmt {
        const isConst = this.previous().type === TokenType.LOCKEDIN;
        const name = this.consume(TokenType.IDENTIFIER, "Expected variable name.");

        let initializer: Expr | null = null;
        if (this.match(TokenType.EQUAL)) {
            initializer = this.expression();
        } else if (isConst) {
            throw this.error(name, "A lockedin (const) variable needs a value.");
        }

        this.consume(TokenType.SEMICOLON, "Expected ';' after variable declaration.");
        return { kind: 'VarDecl', isConst, name, initializer };
    }

    private functionDeclaration(): FunctionDeclStmt {
        const name = this.consume(TokenType.IDENTIFIER, "Expected function name.");
        this.consume(TokenType.LEFT_PAREN, "Expected '(' after function name.");

        const params: Token[] = [];
        if (!this.check(TokenType.RIGHT_PAREN)) {
            do {
                params.push(this.consume(TokenType.IDENTIFIER, "Expected parameter name."));
            } while (this.match(TokenType.COMMA));
        }
        this.consume(TokenType.RIGHT_PAREN, "Expected ')' after parameters.");

        this.consume(TokenType.LEFT_BRACE, "Expected '{' before function body.");
        const body = this.block();

        return { kind: 'FunctionDecl', name, params, body };
    }

    // guild Player { name, hp }
    private guildDeclaration(): GuildDeclStmt {
        const name = this.consume(TokenType.IDENTIFIER, "Expected guild name.");
        this.consume(TokenType.LEFT_BRACE, "Expected '{' before guild fields.");

        const fields: Token[] = [];
        while (!this.check(TokenType.RIGHT_BRACE) && !this.isAtEnd()) {
            const field = this.consume(TokenType.IDENTIFIER, "Expected field name.");
            if (fields.some((f) => f.value === field.value)) {
                this.error(field, `Duplicate field '${field.value}' in guild '${name.value}'.`);
            }
            fields.push(field);
            if (!this.match(TokenType.COMMA)) break; // trailing comma is fine
        }
        this.consume(TokenType.RIGHT_BRACE, "Expected '}' after guild fields.");

        return { kind: 'GuildDecl', name, fields };
    }

    // ── Statements ────────────────────────────

    private statement(): Stmt {
        if (this.match(TokenType.CHAT)) return this.printStatement();
        if (this.match(TokenType.LEFT_BRACE)) return { kind: 'Block', statements: this.block(), scoped: true };
        if (this.match(TokenType.SKILLCHECK)) return this.ifStatement();
        if (this.match(TokenType.GRIND)) return this.whileStatement();
        if (this.match(TokenType.FARM)) return this.forStatement();
        if (this.match(TokenType.GG)) return this.returnStatement();
        if (this.match(TokenType.RAGEQUIT)) return this.breakStatement();
        if (this.match(TokenType.RESPAWN)) return this.continueStatement();
        if (this.match(TokenType.TRY)) return this.tryStatement();
        if (this.match(TokenType.RANK)) return this.rankStatement();

        return this.expressionStatement();
    }

    private printStatement(): PrintStmt {
        this.consume(TokenType.LEFT_PAREN, "Expected '(' after 'chat'.");
        const value = this.expression();
        this.consume(TokenType.RIGHT_PAREN, "Expected ')' after value.");
        this.consume(TokenType.SEMICOLON, "Expected ';' after chat statement.");
        return { kind: 'Print', expression: value };
    }

    private block(): Stmt[] {
        const statements: Stmt[] = [];
        while (!this.check(TokenType.RIGHT_BRACE) && !this.isAtEnd()) {
            const stmt = this.declaration();
            if (stmt !== null) statements.push(stmt);
        }
        this.consume(TokenType.RIGHT_BRACE, "Expected '}' after block.");
        return statements;
    }

    // skillcheck (cond) { ... } retry (cond) { ... } ... skillissue { ... }
    // 'retry' chains desugar into nested else-if IfStmts.
    private ifStatement(): IfStmt {
        const keyword = this.previous().value;
        this.consume(TokenType.LEFT_PAREN, `Expected '(' after '${keyword}'.`);
        const condition = this.expression();
        this.consume(TokenType.RIGHT_PAREN, "Expected ')' after condition.");

        const thenBranch = this.statement();
        let elseBranch: Stmt | null = null;

        if (this.match(TokenType.RETRY)) {
            // 'retry' behaves exactly like another if, nested as the else branch
            elseBranch = this.ifStatement();
        } else if (this.match(TokenType.SKILLISSUE)) {
            elseBranch = this.statement();
        }

        return { kind: 'If', condition, thenBranch, elseBranch };
    }

    private whileStatement(): WhileStmt {
        this.consume(TokenType.LEFT_PAREN, "Expected '(' after 'grind'.");
        const condition = this.expression();
        this.consume(TokenType.RIGHT_PAREN, "Expected ')' after condition.");
        const body = this.statement();
        return { kind: 'While', condition, body };
    }

    // Classic C-style for loop:
    // farm (vibe i = 0; i < 10; i = i + 1) { ... }
    private forStatement(): ForStmt {
        this.consume(TokenType.LEFT_PAREN, "Expected '(' after 'farm'.");

        let initializer: Stmt | null;
        if (this.match(TokenType.SEMICOLON)) {
            initializer = null;
        } else if (this.match(TokenType.VIBE, TokenType.LOCKEDIN)) {
            initializer = this.varDeclaration();
        } else {
            initializer = this.expressionStatement();
        }

        let condition: Expr | null = null;
        if (!this.check(TokenType.SEMICOLON)) {
            condition = this.expression();
        }
        this.consume(TokenType.SEMICOLON, "Expected ';' after loop condition.");

        let increment: Expr | null = null;
        if (!this.check(TokenType.RIGHT_PAREN)) {
            increment = this.expression();
        }
        this.consume(TokenType.RIGHT_PAREN, "Expected ')' after farm clauses.");

        const body = this.statement();

        return { kind: 'For', initializer, condition, increment, body };
    }

    private returnStatement(): ReturnStmt {
        const keyword = this.previous();
        let value: Expr | null = null;
        if (!this.check(TokenType.SEMICOLON)) {
            value = this.expression();
        }
        this.consume(TokenType.SEMICOLON, "Expected ';' after gg (return).");
        return { kind: 'Return', keyword, value };
    }

    private breakStatement(): BreakStmt {
        const keyword = this.previous();
        this.consume(TokenType.SEMICOLON, "Expected ';' after ragequit (break).");
        return { kind: 'Break', keyword };
    }

    private continueStatement(): ContinueStmt {
        const keyword = this.previous();
        this.consume(TokenType.SEMICOLON, "Expected ';' after respawn (continue).");
        return { kind: 'Continue', keyword };
    }

    // try { ... } catch (err) { ... } finally { ... }  — catch and finally are each optional, but not both
    private tryStatement(): TryStmt {
        const keyword = this.previous();
        this.consume(TokenType.LEFT_BRACE, "Expected '{' after 'try'.");
        const body = this.block();

        let catchParam: Token | null = null;
        let catchBody: Stmt[] | null = null;
        if (this.match(TokenType.CATCH)) {
            if (this.match(TokenType.LEFT_PAREN)) {
                catchParam = this.consume(TokenType.IDENTIFIER, "Expected error variable name.");
                this.consume(TokenType.RIGHT_PAREN, "Expected ')' after error variable.");
            }
            this.consume(TokenType.LEFT_BRACE, "Expected '{' after 'catch'.");
            catchBody = this.block();
        }

        let finallyBody: Stmt[] | null = null;
        if (this.match(TokenType.FINALLY)) {
            this.consume(TokenType.LEFT_BRACE, "Expected '{' after 'finally'.");
            finallyBody = this.block();
        }

        if (catchBody === null && finallyBody === null) {
            throw this.error(keyword, "A 'try' needs a 'catch' or 'finally' block.");
        }
        return { kind: 'Try', body, catchParam, catchBody, finallyBody };
    }

    // rank (x) { 1 => stmt  2, 3 => { ... }  skillissue => stmt }
    // The first matching arm runs; there is no fallthrough.
    private rankStatement(): RankStmt {
        this.consume(TokenType.LEFT_PAREN, "Expected '(' after 'rank'.");
        const subject = this.expression();
        this.consume(TokenType.RIGHT_PAREN, "Expected ')' after rank value.");
        this.consume(TokenType.LEFT_BRACE, "Expected '{' before rank arms.");

        const arms: RankArm[] = [];
        let sawDefault = false;
        while (!this.check(TokenType.RIGHT_BRACE) && !this.isAtEnd()) {
            let patterns: Expr[] | null = null;
            if (this.match(TokenType.SKILLISSUE)) {
                if (sawDefault) this.error(this.previous(), "A rank can only have one 'skillissue' arm.");
                sawDefault = true;
            } else {
                if (sawDefault) this.error(this.peek(), "The 'skillissue' arm must come last.");
                patterns = [];
                do {
                    patterns.push(this.expression());
                } while (this.match(TokenType.COMMA));
            }
            this.consume(TokenType.ARROW, "Expected '=>' after rank value.");
            arms.push({ patterns, body: this.statement() });
        }
        this.consume(TokenType.RIGHT_BRACE, "Expected '}' after rank arms.");

        return { kind: 'Rank', subject, arms };
    }

    private expressionStatement(): ExpressionStmt {
        const expr = this.expression();
        this.consume(TokenType.SEMICOLON, "Expected ';' after expression.");
        return { kind: 'ExpressionStmt', expression: expr };
    }

    // ── Expressions (precedence climbing) ────
    // assignment → or → and → equality → comparison → term → factor → unary → call → primary

    private expression(): Expr {
        return this.assignment();
    }

    private assignment(): Expr {
        const expr = this.or();

        const compound = COMPOUND_OPS.get(this.peek().type);
        if (this.check(TokenType.EQUAL) || compound !== undefined) {
            const equals = this.advance();
            const value = this.assignment(); // right-associative
            const operator = compound && { ...compound, line: equals.line };
            return this.makeAssignment(expr, value, equals, operator);
        }

        return expr;
    }

    // Turns `target = value` into the right node for the kind of target.
    private makeAssignment(target: Expr, value: Expr, at: Token, operator?: Token, postfix?: boolean): Expr {
        switch (target.kind) {
            case 'Variable':
                return { kind: 'Assign', name: target.name, value, operator, postfix };
            case 'Get':
                return { kind: 'Set', object: target.object, name: target.name, value, operator, postfix };
            case 'Index':
                return {
                    kind: 'IndexSet', object: target.object, index: target.index,
                    bracket: target.bracket, value, operator, postfix,
                };
        }
        // Report but don't unwind: the parser isn't confused, just the target is wrong.
        this.error(at, "Invalid assignment target.");
        return target;
    }

    private or(): Expr {
        let expr = this.and();
        while (this.match(TokenType.OR)) {
            const operator = this.previous();
            const right = this.and();
            expr = { kind: 'Logical', left: expr, operator, right };
        }
        return expr;
    }

    private and(): Expr {
        let expr = this.equality();
        while (this.match(TokenType.AND)) {
            const operator = this.previous();
            const right = this.equality();
            expr = { kind: 'Logical', left: expr, operator, right };
        }
        return expr;
    }

    // Shared loop for all left-associative binary precedence levels.
    private binary(next: () => Expr, ...types: TokenType[]): Expr {
        let expr = next();
        while (this.match(...types)) {
            const operator = this.previous();
            const right = next();
            expr = { kind: 'Binary', left: expr, operator, right };
        }
        return expr;
    }

    private equality(): Expr {
        return this.binary(() => this.comparison(), TokenType.EQUAL_EQUAL, TokenType.BANG_EQUAL);
    }

    private comparison(): Expr {
        return this.binary(
            () => this.term(),
            TokenType.GREATER, TokenType.GREATER_EQUAL,
            TokenType.LESS, TokenType.LESS_EQUAL
        );
    }

    private term(): Expr {
        return this.binary(() => this.factor(), TokenType.PLUS, TokenType.MINUS);
    }

    private factor(): Expr {
        return this.binary(() => this.unary(), TokenType.STAR, TokenType.SLASH, TokenType.PERCENT);
    }

    private unary(): Expr {
        if (this.match(TokenType.BANG, TokenType.MINUS)) {
            const operator = this.previous();
            const right = this.unary();
            return { kind: 'Unary', operator, right };
        }
        return this.postfix();
    }

    // x++ / x--: adds or subtracts 1 and yields the old value
    private postfix(): Expr {
        const expr = this.call();
        if (this.match(TokenType.PLUS_PLUS, TokenType.MINUS_MINUS)) {
            const op = this.previous();
            const operator: Token = {
                type: op.type === TokenType.PLUS_PLUS ? TokenType.PLUS : TokenType.MINUS,
                value: op.value,
                line: op.line,
            };
            return this.makeAssignment(expr, { kind: 'Literal', value: 1 }, op, operator, true);
        }
        return expr;
    }

    private call(): Expr {
        let expr = this.primary();

        while (true) {
            if (this.match(TokenType.LEFT_PAREN)) {
                expr = this.finishCall(expr);
            } else if (this.match(TokenType.DOT)) {
                const name = this.consume(TokenType.IDENTIFIER, "Expected field name after '.'.");
                expr = { kind: 'Get', object: expr, name };
            } else if (this.match(TokenType.LEFT_BRACKET)) {
                const bracket = this.previous();
                const index = this.expression();
                this.consume(TokenType.RIGHT_BRACKET, "Expected ']' after index.");
                expr = { kind: 'Index', object: expr, index, bracket };
            } else {
                return expr;
            }
        }
    }

    // Comma-separated expressions up to `close`; a trailing comma is allowed when `trailing` is set.
    private list(close: TokenType, trailing: boolean): Expr[] {
        const items: Expr[] = [];
        if (this.check(close)) return items;
        do {
            if (trailing && this.check(close)) break;
            items.push(this.expression());
        } while (this.match(TokenType.COMMA));
        return items;
    }

    private finishCall(callee: Expr): CallExpr {
        const args = this.list(TokenType.RIGHT_PAREN, false);
        const paren = this.consume(TokenType.RIGHT_PAREN, "Expected ')' after arguments.");
        return { kind: 'Call', callee, args, paren };
    }

    private primary(): Expr {
        if (this.match(TokenType.TRUE)) return { kind: 'Literal', value: true };
        if (this.match(TokenType.FALSE)) return { kind: 'Literal', value: false };
        if (this.match(TokenType.NULL)) return { kind: 'Literal', value: null };
        if (this.match(TokenType.LEFT_BRACKET)) {
            const elements = this.list(TokenType.RIGHT_BRACKET, true);
            this.consume(TokenType.RIGHT_BRACKET, "Expected ']' after array elements.");
            return { kind: 'Array', elements };
        }
        if (this.match(TokenType.SPAWN)) {
            // spawn Player("Ana", 100)
            const keyword = this.previous();
            const name = this.consume(TokenType.IDENTIFIER, "Expected guild name after 'spawn'.");
            this.consume(TokenType.LEFT_PAREN, "Expected '(' after guild name.");
            const args = this.list(TokenType.RIGHT_PAREN, false);
            this.consume(TokenType.RIGHT_PAREN, "Expected ')' after arguments.");
            return { kind: 'Spawn', keyword, guild: { kind: 'Variable', name }, args };
        }
        if (this.match(TokenType.NUMBER)) {
            return { kind: 'Literal', value: Number(this.previous().value) };
        }
        if (this.match(TokenType.STRING)) {
            return { kind: 'Literal', value: this.previous().value };
        }
        if (this.match(TokenType.IDENTIFIER)) {
            return { kind: 'Variable', name: this.previous() };
        }
        if (this.match(TokenType.LEFT_PAREN)) {
            const expr = this.expression();
            this.consume(TokenType.RIGHT_PAREN, "Expected ')' after expression.");
            return { kind: 'Grouping', expression: expr };
        }

        throw this.error(this.peek(), "Expected expression.");
    }
}
