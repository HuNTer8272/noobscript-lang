# NoobScript

A programming language that uses gaming and internet slang as its syntax.
`.noob` files, a real interpreter, and a VS Code extension.

```noob
queue greet(name) {
    gg "gg wp, " + name;
}

farm (vibe i = 0; i < 3; i = i + 1) {
    chat(greet("player" + i));
}
```

```
gg wp, player0
gg wp, player1
gg wp, player2
```

## Install

Requires [Node.js](https://nodejs.org) 18 or newer.

```sh
npm install -g noobscript-lang
```

## Usage

```sh
noob hello.noob     # run a file (from any folder)
noob                # interactive REPL
```

For syntax highlighting, a file icon and a ▶ Run button, install the **NoobScript** extension from the VS Code Marketplace.

## Syntax

| NoobScript | Means | Example |
|---|---|---|
| `vibe` | variable | `vibe hp = 100;` |
| `lockedin` | constant | `lockedin MAX = 3;` |
| `chat(...)` | print | `chat("hello");` |
| `skillcheck` | if | `skillcheck (hp > 0) { ... }` |
| `retry` | else if | `retry (hp == 0) { ... }` |
| `skillissue` | else | `skillissue { ... }` |
| `grind` | while | `grind (hp > 0) { ... }` |
| `farm` | for | `farm (vibe i = 0; i < 10; i = i + 1) { ... }` |
| `ragequit` | break | `ragequit;` |
| `respawn` | continue | `respawn;` |
| `rank` | switch | `rank (lvl) { 1 => chat("gold"); skillissue => chat("other"); }` |
| `queue` | function | `queue add(a, b) { ... }` |
| `gg` | return | `gg a + b;` |
| `true` / `false` | booleans | `vibe alive = true;` |
| `nihil` | null | `vibe loot = nihil;` |
| `guild` | struct | `guild Player { name, hp }` |
| `spawn` | new | `vibe p = spawn Player("Ana", 100);` |
| `try` / `catch` / `finally` | error handling | `try { ... } catch (e) { chat(e); }` |

Operators: `+ - * / %`, `== != < <= > >=`, `&& || !`, `= += -= *= /= %=`, `x++ x--`.
Comments start with `//`. Strings support `\n`, `\t`, `\"` and `\\`.

### Arrays

```noob
vibe loot = ["sword", "potion"];
push(loot, "shield");
loot[0] = "big sword";
chat(loot[1]);          // potion
chat(len(loot));        // 3
chat(loot);             // [big sword, potion, shield]
```

Indexes start at 0, and reading outside the array is an error. Strings can be indexed too (`"gg"[0]`), but not changed.
Arrays are shared, not copied: `vibe b = a;` makes `b` the same array as `a`.

### Guilds (structs)

A `guild` is a named group of fields. `spawn` creates one, filling the fields in order.

```noob
guild Player { name, hp }

vibe p = spawn Player("Ana", 100);
p.hp -= 10;
chat(p.name);   // Ana
chat(p);        // Player { name: Ana, hp: 90 }
```

Fields are fixed: `p.mana = 5` is an error if `Player` has no `mana` field, which catches typos.
Like arrays, guild members are shared, not copied, and `==` checks whether two values are the same member.

### rank (switch)

```noob
rank (lvl) {
    1 => chat("gold");
    2, 3 => chat("silver");
    skillissue => { chat("keep grinding"); }
}
```

The first arm whose value equals the subject runs, and only that arm (no fallthrough). `skillissue =>` is the optional default and must come last.

### try / catch / finally

```noob
try {
    chat(loot[99]);
} catch (e) {
    chat("oops: " + e);   // oops: Index 99 is out of bounds (length 3).
} finally {
    chat("always runs");
}
```

`catch` gets the error message as a string; `(e)` can be left out. You need at least one of `catch` or `finally`.

### Built-in functions

| Function | Returns |
|---|---|
| `len(x)` | length of a string or array |
| `str(x)` | `x` as a string |
| `num(s)` | `s` as a number |
| `rng(min, max)` | random whole number from `min` to `max` |
| `clock()` | current time in seconds |
| `input()` / `input(prompt)` | one line typed by the user, or `nihil` at end of input |
| `push(arr, x)` | adds `x` to the end of `arr`, returns the new length |
| `pop(arr)` | removes and returns the last item of `arr` |
| `floor(n)` | `n` rounded down |
| `abs(n)` | `n` without its sign |
| `upper(s)` / `lower(s)` | `s` in upper / lower case |

`input()` works when running a file; it isn't available in the REPL.

### Example: FizzBuzz

```noob
farm (vibe i = 1; i <= 15; i = i + 1) {
    skillcheck (i % 15 == 0) chat("FizzBuzz");
    retry (i % 3 == 0) chat("Fizz");
    retry (i % 5 == 0) chat("Buzz");
    skillissue chat(i);
}
```

More programs are in [`examples/`](examples).

## Development

```sh
git clone <this repo>
cd NoobScript
npm install
npm run dev -- examples/hello.noob   # run straight from TypeScript source
npm run build                        # compile to dist/
npm install -g .                     # put your local build on PATH as `noob`
```

### How it works

Source code goes through four stages:

```
.noob source → Lexer → tokens → Parser → AST → Resolver → Interpreter → output
```

| Folder | What's in it |
|---|---|
| `src/lexer/` | turns source text into tokens; keyword table is in `token.ts` |
| `src/parser/` | builds the abstract syntax tree (`ast.ts`) with a recursive-descent parser |
| `src/interpreter/` | resolver (scope analysis, static checks) and tree-walking interpreter |
| `src/runtime/` | wires the stages together and defines built-in functions |
| `src/cli/` | the `noob` command and REPL |
| `noobscript-vscode/` | VS Code extension: grammar, file icon, Run button |

To build the VS Code extension: `npm run package:vscode` (creates a `.vsix` in `noobscript-vscode/`).

## License

ISC
