import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Runtime } from '../src/runtime/runtime';

// Runs NoobScript source and captures output; `lines` feeds input().
function run(source: string, lines: string[] = []) {
    const out: string[] = [];
    const err: string[] = [];
    const ok = new Runtime({
        out: (s) => out.push(s),
        err: (s) => err.push(s),
        input: () => lines.shift() ?? null,
    }).run(source);
    return { ok, out, err };
}

const firstError = (source: string) => run(source).err[0];

// ── arrays ──

test('array literals, indexing, assignment and nesting', () => {
    const r = run(`
        vibe loot = ["sword", "potion",];
        loot[1] = "shield";
        vibe grid = [[1, 2], [3, 4]];
        grid[1][0] += 10;
        chat(loot); chat(loot[0]); chat(grid); chat([]);
    `);
    assert.deepEqual(r.out, ['[sword, shield]', 'sword', '[[1, 2], [13, 4]]', '[]']);
});

test('push, pop and len on arrays', () => {
    const r = run('vibe a = [1]; chat(push(a, 2)); chat(pop(a)); chat(len(a)); chat(a);');
    assert.deepEqual(r.out, ['2', '2', '1', '[1]']);
});

test('arrays are shared by reference and compared by identity', () => {
    const r = run('vibe a = [1]; vibe b = a; push(b, 2); chat(a); chat(a == b); chat([1] == [1]);');
    assert.deepEqual(r.out, ['[1, 2]', 'true', 'false']);
});

test('strings can be indexed but not assigned into', () => {
    assert.deepEqual(run('chat("gg"[1]);').out, ['g']);
    assert.match(firstError('vibe s = "ab"; s[0] = "x";'), /strings can't be changed/);
});

test('array errors', () => {
    assert.match(firstError('vibe a = [1]; chat(a[1]);'), /\[line 1\] Runtime error: Index 1 is out of bounds \(length 1\)/);
    assert.match(firstError('vibe a = [1]; chat(a[-1]);'), /out of bounds/);
    assert.match(firstError('vibe a = [1]; chat(a[0.5]);'), /whole number/);
    assert.match(firstError('vibe n = 5; chat(n[0]);'), /Can only index arrays and strings/);
    assert.match(firstError('pop([]);'), /empty array/);
    assert.match(firstError('push("x", 1);'), /expects an array/);
});

test('arrays that contain themselves print without hanging', () => {
    assert.deepEqual(run('vibe a = [1]; push(a, a); chat(a);').out, ['[1, ...]']);
});

// ── guild / spawn ──

test('guilds: spawn, read and write fields, print', () => {
    const r = run(`
        guild Player { name, hp }
        vibe p = spawn Player("Ana", 100);
        p.hp = p.hp - 10;
        chat(p.name); chat(p.hp); chat(p); chat(Player);
    `);
    assert.deepEqual(r.out, ['Ana', '90', 'Player { name: Ana, hp: 90 }', '<guild Player>']);
});

test('guild members are passed by reference', () => {
    const r = run(`
        guild Player { hp }
        queue heal(p) { p.hp += 5; }
        vibe p = spawn Player(10); heal(p); chat(p.hp);
    `);
    assert.deepEqual(r.out, ['15']);
});

test('guilds nest inside arrays and other guilds', () => {
    const r = run(`
        guild Item { name }
        guild Player { name, bag }
        vibe p = spawn Player("Ana", [spawn Item("sword")]);
        chat(p.bag[0].name); chat(p);
    `);
    assert.deepEqual(r.out, ['sword', 'Player { name: Ana, bag: [Item { name: sword }] }']);
});

test('guild errors', () => {
    const g = 'guild Player { name, hp } vibe p = spawn Player("Ana", 1);';
    assert.match(firstError(g + 'chat(p.mana);'), /Guild 'Player' has no field 'mana'/);
    assert.match(firstError(g + 'p.mana = 5;'), /Guild 'Player' has no field 'mana'/);
    assert.match(firstError(g + 'spawn Player("x");'), /has 2 fields but spawn got 1 values/);
    assert.match(firstError(g + 'Player("x", 1);'), /Use 'spawn Player\(...\)'/);
    assert.match(firstError('vibe x = 1; spawn x();'), /'x' is not a guild/);
    assert.match(firstError('vibe n = 1; chat(n.hp);'), /Only guild members have fields/);
    assert.match(firstError('guild P { a, a }'), /Syntax error.*Duplicate field 'a'/);
});

// ── try / catch / finally ──

test('catch receives the runtime error message', () => {
    const r = run('try { chat(1 / 0); chat("skipped"); } catch (e) { chat("caught: " + e); } chat("after");');
    assert.deepEqual(r.out, ['caught: Division by zero.', 'after']);
});

test('catch without a variable, and errors from deep inside calls', () => {
    const r = run('queue boom() { gg nope; } try { boom(); } catch { chat("handled"); }');
    assert.deepEqual(r.out, ['handled']);
});

test('finally always runs, and a gg in try survives calls made in finally', () => {
    const r = run(`
        queue other() { gg "other"; }
        queue f() { try { gg "try"; } finally { chat(other()); } }
        chat(f());
        try { chat("body"); } finally { chat("finally"); }
    `);
    assert.deepEqual(r.out, ['other', 'try', 'body', 'finally']);
});

test('try without catch still reports the error after finally', () => {
    const r = run('try { chat(1 / 0); } finally { chat("cleanup"); }');
    assert.equal(r.ok, false);
    assert.deepEqual(r.out, ['cleanup']);
    assert.match(r.err[0], /Division by zero/);
});

test('ragequit inside try breaks the enclosing loop', () => {
    const r = run('farm (vibe i = 0; i < 5; i++) { try { skillcheck (i == 2) ragequit; chat(i); } catch {} }');
    assert.deepEqual(r.out, ['0', '1']);
});

test("try needs catch or finally", () => {
    assert.match(firstError('try { chat(1); }'), /needs a 'catch' or 'finally'/);
});

// ── rank ──

test('rank picks the first matching arm, with multiple values and a default', () => {
    const r = run(`
        queue tier(n) {
            rank (n) {
                1 => gg "gold";
                2, 3 => gg "silver";
                skillissue => gg "bronze";
            }
        }
        chat(tier(1)); chat(tier(3)); chat(tier(9));
        rank ("x") { "y" => chat("no"); }
        chat("no default is fine");
    `);
    assert.deepEqual(r.out, ['gold', 'silver', 'bronze', 'no default is fine']);
});

test('rank syntax errors', () => {
    assert.match(firstError('rank (1) { skillissue => chat(1); 1 => chat(2); }'), /must come last/);
    assert.match(firstError('rank (1) { 1 chat(1); }'), /Expected '=>'/);
});

// ── respawn (continue) ──

test('respawn skips to the next iteration in farm and grind', () => {
    const r = run(`
        farm (vibe i = 0; i < 5; i++) { skillcheck (i % 2 == 0) respawn; chat(i); }
        vibe j = 0;
        grind (j < 4) { j++; skillcheck (j == 2) { respawn; } chat("j" + j); }
    `);
    assert.deepEqual(r.out, ['1', '3', 'j1', 'j3', 'j4']);
});

test('respawn outside a loop is a syntax error', () => {
    assert.match(firstError('respawn;'), /outside of a loop/);
    assert.match(firstError('grind (true) { queue f() { respawn; } ragequit; }'), /outside of a loop/);
});

// ── compound assignment and ++ / -- ──

test('compound assignment operators', () => {
    const r = run(`
        vibe x = 10;
        x += 5; chat(x); x -= 3; chat(x); x *= 2; chat(x); x /= 4; chat(x); x %= 4; chat(x);
        vibe s = "gg"; s += " wp"; chat(s);
    `);
    assert.deepEqual(r.out, ['15', '12', '24', '6', '2', 'gg wp']);
});

test('x++ and x-- yield the old value', () => {
    const r = run('vibe x = 1; chat(x++); chat(x); chat(x--); chat(x);');
    assert.deepEqual(r.out, ['1', '2', '2', '1']);
});

test('compound assignment evaluates the target once', () => {
    const r = run(`
        vibe calls = 0;
        vibe a = [0, 0];
        queue idx() { calls++; gg 1; }
        a[idx()] += 5;
        chat(a); chat(calls);
    `);
    assert.deepEqual(r.out, ['[0, 5]', '1']);
});

test('compound assignment errors', () => {
    assert.match(firstError('lockedin x = 1; x++;'), /lockedin/);
    assert.match(firstError('vibe x = true; x += 1;'), /Operands of '\+=' must be numbers or strings/);
    assert.match(firstError('5++;'), /Invalid assignment target/);
});

// ── built-ins ──

test('floor, abs, upper, lower', () => {
    const r = run('chat(floor(3.9)); chat(floor(-1.5)); chat(abs(-4)); chat(upper("gg")); chat(lower("WP"));');
    assert.deepEqual(r.out, ['3', '-2', '4', 'GG', 'wp']);
    assert.match(firstError('floor("1");'), /floor\(\) expects a number/);
    assert.match(firstError('upper(1);'), /upper\(\) expects a string/);
});

test('input reads lines and returns nihil at end of input', () => {
    const r = run('vibe a = input("Name? "); chat("hi " + a); chat(input());', ['Ana']);
    assert.deepEqual(r.out, ['hi Ana', 'nihil']);
});

test('input is an error when no input source is wired up', () => {
    const err: string[] = [];
    new Runtime({ out: () => {}, err: (s) => err.push(s) }).run('input();');
    assert.match(err[0], /input\(\) isn't available here/);
});

test('optional-argument arity is checked', () => {
    assert.match(firstError('input(1, 2);'), /expected 0 to 1 arguments but got 2/);
});
