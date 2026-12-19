# Spark Language (2.0)

Spark is Koder's native language for **micro-app dashboards**: metadata, state variables, log lines and rendered widgets. Spark 2.0 adds real computation while keeping every Spark 1.x program valid.

## Example

```spark
app "User Engagement Counter"
author "Perseu"

set counter_value = 40 + 2
set active_users = 1024
set growth = active_users / 4

print "Active users: " + active_users
print "Projected growth: " + growth

if counter_value >= 42
  print "Counter goal reached!"
else
  print "Counter still warming up..."
end

set ticks = 0
repeat 3
  set ticks = ticks + 1
  print "Sync tick " + ticks
end

show counter_value
show ticks
```

## Statements

| Statement | Meaning |
|---|---|
| `app "Name"` | Micro-app title |
| `author "Name"` | Developer credit |
| `set name = expression` | Declare or update a variable |
| `print expression` | Append a line to the app stage output |
| `show name` | Render a variable as a widget (latest value wins) |
| `if condition` … `else` … `end` | Conditional block; `else` is optional |
| `repeat n` … `end` | Run the block `n` times (`n` is any numeric expression) |
| `// …` or `# …` | Comment (outside strings) |

Blocks nest freely (`if` inside `repeat`, etc.) and every block needs its `end`.

## Values and expressions

- **Numbers**: `42`, `3.14` — arithmetic `+ - * / %`, parentheses, unary `-`, usual precedence (`2 + 3 * 4` is `14`).
- **Strings**: `"double"` or `'single'` quotes, with `\n`, `\t` and `\"` escapes. `+` concatenates, converting numbers/booleans to text: `"score: " + 10`.
- **Booleans**: `true`, `false`.
- **Comparisons**: `== != < <= > >=`. `"42" == 42` is `true` (1.x stored everything as strings).
- **Logic**: `and`, `or`, `not` — e.g. `if x > 5 and x < 20`.
- **Variables**: read them by name in any expression. Reading an undefined variable is an error.

## Errors and safety caps

Errors name the line: `Spark error on line 4: Undefined variable "x"`. Division by zero, unknown statements, missing `end` and stray `else`/`end` are all reported this way.

To keep the IDE responsive, execution is capped:

- 50,000 executed steps total
- 10,000 iterations per `repeat` block
- 1,000 printed lines (extra output is truncated with a note)

## Spark 1.x compatibility

1.x syntax — string-only `set`, `print "text"`, `print variable`, `show variable`, comments — runs unchanged in 2.0. One deliberate upgrade: `print someVariable` where the variable doesn't exist is now a clear error instead of printing the raw word.
