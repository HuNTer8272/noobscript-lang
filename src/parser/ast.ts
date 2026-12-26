import { Token } from '../lexer/token';

// ── Expressions ──────────────────────────────

export type Expr =
    | BinaryExpr
    | LogicalExpr
    | UnaryExpr
    | LiteralExpr
    | ArrayExpr
    | VariableExpr
    | AssignExpr
    | CallExpr
    | GetExpr
    | SetExpr
    | IndexExpr
    | IndexSetExpr
    | SpawnExpr
    | GroupingExpr;

export interface BinaryExpr {
    kind: 'Binary';
    left: Expr;
    operator: Token;
    right: Expr;
}

export interface LogicalExpr {
    kind: 'Logical'; // && and || (short-circuit)
    left: Expr;
    operator: Token;
    right: Expr;
}

export interface UnaryExpr {
    kind: 'Unary';
    operator: Token;
    right: Expr;
}

export interface LiteralExpr {
    kind: 'Literal';
    value: string | number | boolean | null;
}

export interface ArrayExpr {
    kind: 'Array'; // ["sword", "potion"]
    elements: Expr[];
}

// Shared by every assignment form (x = 1, p.hp = 1, a[0] = 1).
// For `x += 1` / `x++`, `operator` is the arithmetic operator to apply
// to the old value; `postfix` makes the expression yield the old value (x++).
export interface Compound {
    operator?: Token;
    postfix?: boolean;
}

export interface VariableExpr {
    kind: 'Variable';
    name: Token;
    depth?: number; // set by the resolver; undefined means global
}

export interface AssignExpr extends Compound {
    kind: 'Assign';
    name: Token;
    value: Expr;
    depth?: number; // set by the resolver; undefined means global
}

export interface CallExpr {
    kind: 'Call';
    callee: Expr;
    args: Expr[];
    paren: Token; // for error reporting (line info)
}

export interface GetExpr {
    kind: 'Get'; // player.hp
    object: Expr;
    name: Token;
}

export interface SetExpr extends Compound {
    kind: 'Set'; // player.hp = 50
    object: Expr;
    name: Token;
    value: Expr;
}

export interface IndexExpr {
    kind: 'Index'; // loot[0]
    object: Expr;
    index: Expr;
    bracket: Token; // for error reporting (line info)
}

export interface IndexSetExpr extends Compound {
    kind: 'IndexSet'; // loot[0] = "shield"
    object: Expr;
    index: Expr;
    bracket: Token;
    value: Expr;
}

export interface SpawnExpr {
    kind: 'Spawn'; // spawn Player("Ana", 100)
    keyword: Token;
    guild: VariableExpr;
    args: Expr[];
}

export interface GroupingExpr {
    kind: 'Grouping';
    expression: Expr;
}

// ── Statements ────────────────────────────────

export type Stmt =
    | VarDeclStmt
    | PrintStmt
    | ExpressionStmt
    | BlockStmt
    | IfStmt
    | WhileStmt
    | ForStmt
    | FunctionDeclStmt
    | GuildDeclStmt
    | ReturnStmt
    | BreakStmt
    | ContinueStmt
    | TryStmt
    | RankStmt;

export interface VarDeclStmt {
    kind: 'VarDecl';
    isConst: boolean; // true for lockedin, false for vibe
    name: Token;
    initializer: Expr | null;
}

export interface PrintStmt {
    kind: 'Print'; // chat(...)
    expression: Expr;
}

export interface ExpressionStmt {
    kind: 'ExpressionStmt';
    expression: Expr;
}

export interface BlockStmt {
    kind: 'Block';
    statements: Stmt[];
    // false when the block declares nothing, so the interpreter can skip
    // allocating a scope for it (big win for loop bodies). Set by the resolver.
    scoped: boolean;
}

export interface IfStmt {
    kind: 'If';
    condition: Expr;
    thenBranch: Stmt;
    elseBranch: Stmt | null; // used for both skillissue and retry chains
}

export interface WhileStmt {
    kind: 'While'; // grind
    condition: Expr;
    body: Stmt;
}

export interface ForStmt {
    kind: 'For'; // farm
    initializer: Stmt | null;
    condition: Expr | null;
    increment: Expr | null;
    body: Stmt;
}

export interface FunctionDeclStmt {
    kind: 'FunctionDecl'; // queue
    name: Token;
    params: Token[];
    body: Stmt[];
}

export interface GuildDeclStmt {
    kind: 'GuildDecl'; // guild Player { name, hp }  (a struct: fixed named fields)
    name: Token;
    fields: Token[];
}

export interface ReturnStmt {
    kind: 'Return'; // gg
    keyword: Token;
    value: Expr | null;
}

export interface BreakStmt {
    kind: 'Break'; // ragequit
    keyword: Token;
}

export interface ContinueStmt {
    kind: 'Continue'; // respawn
    keyword: Token;
}

// try { ... } catch (err) { ... } finally { ... }
// Each body always runs in its own scope; catch binds the error message.
export interface TryStmt {
    kind: 'Try';
    body: Stmt[];
    catchParam: Token | null;
    catchBody: Stmt[] | null;
    finallyBody: Stmt[] | null;
}

// rank (x) { 1 => ...; 2, 3 => ...; skillissue => ...; }
export interface RankArm {
    patterns: Expr[] | null; // null for the skillissue (default) arm
    body: Stmt;
}

export interface RankStmt {
    kind: 'Rank';
    subject: Expr;
    arms: RankArm[];
}
