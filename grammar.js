/// <reference types="tree-sitter-cli/dsl" />

const PREC = {
  OR: 1,
  AND: 2,
  COMPARE: 3,
  ADD: 4,
  MUL: 5,
  EXP: 6,
  UNARY: 7,
  // Postfix unwrap (WDL 1.4) binds tighter than any prefix or binary operator.
  UNWRAP: 8,
  CALL: 9,
  MEMBER: 10,
  INDEX: 11,
};

module.exports = grammar({
  name: "wdl",

  extras: ($) => [/\s/, $.comment],

  word: ($) => $.identifier,

  rules: {
    document: ($) =>
      seq(
        optional($.version),
        repeat(choice($.import, $.struct, $.enum, $.task, $.workflow)),
      ),

    version: ($) => seq("version", $.version_identifier),

    version_identifier: (_) => /[0-9]+\.[0-9]+/,

    // Comments have a lower precedence than string text so that a `#` inside a
    // string literal (e.g., `"#FF0000"`) is not lexed as a comment.
    comment: (_) => token(prec(-2, seq("#", /.*/))),

    // Imports

    import: ($) =>
      seq(
        "import",
        choice(
          $._import_form1,
          $._import_form2,
          $._import_form3,
        ),
      ),

    _import_form1: ($) =>
      seq(
        $.import_source,
        optional(seq("as", $.identifier)),
        repeat($.import_alias),
      ),

    import_alias: ($) => seq("alias", $.identifier, "as", $.identifier),

    _import_form2: ($) =>
      seq(
        "*",
        "from",
        $.import_source,
      ),

    _import_form3: ($) =>
      seq(
        $.import_members,
        "from",
        $.import_source,
      ),

    import_members: ($) =>
      seq(
        "{",
        sep1($.import_member, ","),
        optional(","),
        "}",
      ),

    import_member: ($) =>
      seq(
        $.identifier,
        optional(
          seq(
            "as",
            $.identifier,
          ),
        ),
      ),

    import_source: ($) =>
      choice(
        $.string_literal,
        $.symbolic_path,
      ),

    symbolic_path: ($) =>
      seq(
        $.identifier,
        repeat(
          seq(
            token.immediate("/"),
            alias(token.immediate(/[a-zA-Z][a-zA-Z0-9_]*/), $.identifier),
          ),
        ),
      ),

    // Struct

    struct: ($) =>
      seq(
        "struct",
        $.identifier,
        "{",
        repeat(choice($.declaration, $.meta_block, $.parameter_meta_block)),
        "}",
      ),

    // Enum (WDL 1.3)

    enum: ($) =>
      seq(
        "enum",
        $.identifier,
        optional(seq("[", $.type, "]")),
        "{",
        optional(seq(sep1($.enum_choice, ","), optional(","))),
        "}",
      ),

    enum_choice: ($) =>
      seq($.identifier, optional(seq("=", $.expression))),

    // Task

    task: ($) =>
      seq(
        "task",
        $.identifier,
        "{",
        repeat(
          choice(
            $.input_block,
            $.output_block,
            $.command_block,
            $.runtime_block,
            $.requirements_block,
            $.hints_block,
            $.meta_block,
            $.parameter_meta_block,
            $.declaration,
          ),
        ),
        "}",
      ),

    // Workflow

    workflow: ($) =>
      seq(
        "workflow",
        $.identifier,
        "{",
        repeat(
          choice(
            $.input_block,
            $.output_block,
            $.meta_block,
            $.parameter_meta_block,
            $.workflow_hints_block,
            $.call,
            $.scatter,
            $.conditional,
            $.declaration,
          ),
        ),
        "}",
      ),

    // Blocks

    validation_block: ($) =>
        seq("validation", "{", optional(sep1($.validation_clause, ",")), optional(","), "}"),

    validation_clause: ($) =>
        seq($.expression, ":", $.string_literal),

    input_block: ($) =>
      seq("input", "{", repeat(choice($.declaration, $.validation_block)), "}"),

    output_block: ($) =>
      seq("output", "{", repeat(choice($.bound_declaration, $.validation_block)), "}"),

    command_block: ($) =>
      choice($.command_block_curly, $.command_block_heredoc),

    command_block_curly: ($) =>
      seq("command", "{", repeat(choice($.command_text_curly, $.placeholder)), "}"),

    command_block_heredoc: ($) =>
      seq("command", "<<<", repeat(choice($.command_text_heredoc, alias($.heredoc_placeholder, $.placeholder))), ">>>"),

    // Command text has a lower precedence than comments, so a `#` in a command
    // section is still lexed as a comment.
    command_text_curly: (_) =>
      token(prec(-3, /[^~$}]+|[~$][^{]|[~$]/)),

    command_text_heredoc: (_) =>
      token(prec(-3, /([^~><\\]|\\(.|\n))+|~[^{]|~|<[^<]|<<[^<]|>[^>]|>>[^>]/)),

    placeholder: ($) =>
      seq(choice("~{", "${"), repeat($.placeholder_option), $.expression, "}"),

    heredoc_placeholder: ($) =>
      seq("~{", repeat($.placeholder_option), $.expression, "}"),

    // Deprecated (WDL 1.0/1.1) placeholder options: ~{sep=" " x}, ~{default="" x},
    // ~{true="yes" false="no" b}
    placeholder_option: ($) =>
      seq(
        field("name", choice($.identifier, "true", "false")),
        "=",
        field("value", $.string_literal),
      ),

    runtime_block: ($) =>
      seq("runtime", "{", repeat($.runtime_attribute), "}"),

    requirements_block: ($) =>
      seq("requirements", "{", repeat($.runtime_attribute), "}"),

    runtime_attribute: ($) => seq($.identifier, ":", $.expression),

    hints_block: ($) =>
      seq("hints", "{", repeat($.hints_attribute), "}"),

    hints_attribute: ($) => seq($.identifier, ":", $.expression),

    // Hints-scoped literals (WDL 1.2): `hints { ... }`, `input { ... }`, and
    // `output { ... }`. These are expression atoms (see `primary_expression`).
    // Keys of `input` and `output` literals may be dotted.
    hints_literal: ($) =>
      seq(
        "hints",
        "{",
        optional(seq(sep1($.object_field, ","), optional(","))),
        "}",
      ),

    input_literal: ($) =>
      seq(
        "input",
        "{",
        optional(seq(sep1($.hints_literal_field, ","), optional(","))),
        "}",
      ),

    output_literal: ($) =>
      seq(
        "output",
        "{",
        optional(seq(sep1($.hints_literal_field, ","), optional(","))),
        "}",
      ),

    hints_literal_field: ($) =>
      seq($.qualified_identifier, ":", $.expression),

    // Workflow hints (WDL 1.2+) only permit literal values: no expressions and
    // no `null`. Object items must be separated by commas.
    workflow_hints_block: ($) =>
      seq("hints", "{", repeat($.workflow_hints_attribute), "}"),

    workflow_hints_attribute: ($) =>
      seq($.identifier, ":", $.workflow_hints_value),

    workflow_hints_value: ($) =>
      choice(
        $.workflow_hints_object,
        $.workflow_hints_array,
        $.string_literal,
        $.meta_number,
        $.boolean_literal,
      ),

    workflow_hints_object: ($) =>
      seq(
        "{",
        optional(seq(sep1($.workflow_hints_attribute, ","), optional(","))),
        "}",
      ),

    workflow_hints_array: ($) =>
      seq(
        "[",
        optional(seq(sep1($.workflow_hints_value, ","), optional(","))),
        "]",
      ),

    meta_block: ($) =>
      seq("meta", "{", repeat($.meta_attribute), "}"),

    parameter_meta_block: ($) =>
      seq("parameter_meta", "{", repeat($.meta_attribute), "}"),

    meta_attribute: ($) => seq($.identifier, ":", $.meta_value),

    meta_value: ($) =>
      choice(
        $.meta_object,
        $.meta_array,
        $.string_literal,
        $.meta_number,
        $.boolean_literal,
        $.null_literal,
      ),

    meta_number: (_) =>
      token(
        seq(
          optional("-"),
          choice(
            /[0-9]+\.[0-9]*([eE][+-]?[0-9]+)?/,
            /[0-9]+[eE][+-]?[0-9]+/,
            /\.[0-9]+([eE][+-]?[0-9]+)?/,
            /0[xX][0-9a-fA-F]+/,
            /0[oO][0-7]+/,
            /0[bB][01]+/,
            /0[0-7]+/,
            /[0-9]+/,
          ),
        ),
      ),

    meta_object: ($) =>
      seq(
        "{",
        optional(
          seq(
            $.meta_attribute,
            repeat(seq(optional(","), $.meta_attribute)),
            optional(","),
          ),
        ),
        "}",
      ),

    meta_array: ($) =>
      seq(
        "[",
        optional(
          seq($.meta_value, repeat(seq(",", $.meta_value)), optional(",")),
        ),
        "]",
      ),

    multi_line_string: ($) =>
      seq(
        "<<<",
        repeat(
          choice(
            $.multi_line_string_text,
            $.escape_sequence,
            $.line_continuation,
            $.string_placeholder,
          ),
        ),
        ">>>",
      ),

    multi_line_string_text: (_) =>
      token(prec(-1, /[^\\~$>]+|[~$]|>>?/)),

    // Declarations

    declaration: ($) =>
      seq(optional("env"), $.type, $.identifier, optional(seq("=", $.expression))),

    bound_declaration: ($) => seq(optional("env"), $.type, $.identifier, "=", $.expression),

    // Types

    type: ($) =>
      seq(
        choice(
          $.primitive_type,
          $.array_type,
          $.map_type,
          $.pair_type,
          $.object_type,
          $.user_type,
        ),
        optional("?"),
      ),

    primitive_type: (_) =>
      choice("Boolean", "Int", "Float", "String", "File", "Directory"),

    array_type: ($) => seq("Array", "[", $.type, "]", optional("+")),

    map_type: ($) => seq("Map", "[", $.type, ",", $.type, "]"),

    pair_type: ($) => seq("Pair", "[", $.type, ",", $.type, "]"),

    object_type: (_) => "Object",

    user_type: ($) => $.identifier,

    // Call

    call: ($) =>
      seq(
        "call",
        $.qualified_identifier,
        optional(seq("as", $.identifier)),
        repeat(seq("after", $.identifier)),
        optional($.call_body),
      ),

    qualified_identifier: ($) =>
      seq($.identifier, repeat(seq(".", $.identifier))),

    call_body: ($) =>
      seq(
        "{",
        optional(
          choice(
            $.call_inputs,
            seq(sep1($.call_input, ","), optional(",")),
          ),
        ),
        "}",
      ),

    call_inputs: ($) =>
      seq("input", ":", sep1($.call_input, ","), optional(",")),

    call_input: ($) =>
      seq($.identifier, optional(seq("=", $.expression))),

    // Scatter

    scatter: ($) =>
      seq(
        "scatter",
        "(",
        $.identifier,
        "in",
        $.expression,
        ")",
        "{",
        repeat(choice($.call, $.scatter, $.conditional, $.declaration)),
        "}",
      ),

    // Conditional

    conditional: ($) =>
      seq(
        "if",
        "(",
        $.expression,
        ")",
        "{",
        repeat(choice($.call, $.scatter, $.conditional, $.declaration)),
        "}",
        repeat($.conditional_else_if),
        optional($.conditional_else),
      ),

    conditional_else_if: ($) =>
      seq(
        "else",
        "if",
        "(",
        $.expression,
        ")",
        "{",
        repeat(choice($.call, $.scatter, $.conditional, $.declaration)),
        "}",
      ),

    conditional_else: ($) =>
      seq(
        "else",
        "{",
        repeat(choice($.call, $.scatter, $.conditional, $.declaration)),
        "}",
      ),

    // Expressions

    expression: ($) =>
      choice(
        $.or_expression,
        $.and_expression,
        $.equality_expression,
        $.comparison_expression,
        $.addition_expression,
        $.multiplication_expression,
        $.exponentiation_expression,
        $.unary_expression,
        $.unwrap_expression,
        $.apply_expression,
        $.member_expression,
        $.index_expression,
        $.ternary_expression,
        $.primary_expression,
      ),

    or_expression: ($) =>
      prec.left(PREC.OR, seq($.expression, "||", $.expression)),

    and_expression: ($) =>
      prec.left(PREC.AND, seq($.expression, "&&", $.expression)),

    equality_expression: ($) =>
      prec.left(
        PREC.COMPARE,
        seq($.expression, choice("==", "!="), $.expression),
      ),

    comparison_expression: ($) =>
      prec.left(
        PREC.COMPARE,
        seq($.expression, choice("<", "<=", ">", ">="), $.expression),
      ),

    addition_expression: ($) =>
      prec.left(PREC.ADD, seq($.expression, choice("+", "-"), $.expression)),

    exponentiation_expression: ($) =>
      prec.left(PREC.EXP, seq($.expression, "**", $.expression)),

    multiplication_expression: ($) =>
      prec.left(
        PREC.MUL,
        seq($.expression, choice("*", "/", "%"), $.expression),
      ),

    unary_expression: ($) =>
      prec(PREC.UNARY, seq(choice("!", "-"), $.expression)),

    // Postfix unwrap (WDL 1.4): `x!`. The `!=` token always lexes as the
    // inequality operator, so `x!=y` is `x != y`.
    unwrap_expression: ($) =>
      prec.left(PREC.UNWRAP, seq($.expression, "!")),

    apply_expression: ($) =>
      prec(
        PREC.CALL,
        seq($.identifier, "(", optional(sep1($.expression, ",")), ")"),
      ),

    member_expression: ($) =>
      prec.left(PREC.MEMBER, seq($.expression, ".", $.identifier)),

    index_expression: ($) =>
      prec.left(PREC.INDEX, seq($.expression, "[", $.expression, "]")),

    ternary_expression: ($) =>
      prec.right(
        seq("if", $.expression, "then", $.expression, "else", $.expression),
      ),

    primary_expression: ($) =>
      choice(
        $.string_literal,
        $.integer_literal,
        $.float_literal,
        $.boolean_literal,
        $.none_literal,
        $.left_literal,
        $.right_literal,
        $.struct_literal,
        $.identifier,
        $.array_literal,
        $.map_literal,
        $.pair_literal,
        $.object_literal,
        $.hints_literal,
        $.input_literal,
        $.output_literal,
        $.parenthesized_expression,
      ),

    parenthesized_expression: ($) => seq("(", $.expression, ")"),

    // Literals

    boolean_literal: (_) => choice("true", "false"),

    null_literal: (_) => "null",

    none_literal: (_) => "None",

    left_literal: (_) => "left",

    right_literal: (_) => "right",

    integer_literal: (_) =>
      token(
        choice(
          /0[xX][0-9a-fA-F]+/,
          /0[oO][0-7]+/,
          /0[bB][01]+/,
          // Legacy octal (e.g., `0755`) was specified in WDL 1.0 and disallowed
          // starting in WDL 1.1; kept here so WDL 1.0 documents still parse.
          /0[0-7]+/,
          /0/,
          /[1-9][0-9]*/,
        ),
      ),

    float_literal: (_) =>
      token(
        choice(
          /[0-9]+\.[0-9]*([eE][+-]?[0-9]+)?/,
          /[0-9]+[eE][+-]?[0-9]+/,
          /\.[0-9]+([eE][+-]?[0-9]+)?/,
        ),
      ),

    string_literal: ($) =>
      choice($.single_quoted_string, $.double_quoted_string, $.multi_line_string),

    single_quoted_string: ($) =>
      seq(
        "'",
        repeat(
          choice($.string_text_single, $.escape_sequence, $.string_placeholder),
        ),
        "'",
      ),

    double_quoted_string: ($) =>
      seq(
        '"',
        repeat(
          choice($.string_text_double, $.escape_sequence, $.string_placeholder),
        ),
        '"',
      ),

    string_text_single: (_) =>
      token(prec(-1, /[^'\\~$]+|[~$]/)),

    string_text_double: (_) =>
      token(prec(-1, /[^"\\~$]+|[~$]/)),

    string_placeholder: ($) =>
      seq(choice("~{", "${"), repeat($.placeholder_option), $.expression, "}"),

    escape_sequence: (_) =>
      token(
        seq(
          "\\",
          choice(
            /[\\nrt'"~$]/,
            /[0-7]{3}/,
            /x[0-9a-fA-F]{2}/,
            /u[0-9a-fA-F]{4}/,
            /U[0-9a-fA-F]{8}/,
          ),
        ),
      ),

    // A `\` followed by a newline; only valid in multi-line strings.
    line_continuation: (_) => token(seq("\\", /\r?\n/)),

    array_literal: ($) =>
      seq("[", optional(sep1($.expression, ",")), optional(","), "]"),

    map_literal: ($) =>
      seq(
        "{",
        optional(
          seq($.map_entry, repeat(seq(",", $.map_entry)), optional(",")),
        ),
        "}",
      ),

    map_entry: ($) => seq($.expression, ":", $.expression),

    pair_literal: ($) => seq("(", $.expression, ",", $.expression, ")"),

    struct_literal: ($) =>
      seq(
        $.identifier,
        "{",
        optional(
          seq(
            $.object_field,
            repeat(seq(",", $.object_field)),
            optional(","),
          ),
        ),
        "}",
      ),

    object_literal: ($) =>
      seq(
        "object",
        "{",
        optional(
          seq(
            $.object_field,
            repeat(seq(",", $.object_field)),
            optional(","),
          ),
        ),
        "}",
      ),

    object_field: ($) => seq($.identifier, ":", $.expression),

    identifier: (_) => /[a-zA-Z][a-zA-Z0-9_]*/,
  },
});

function sep1(rule, sep) {
  return seq(rule, repeat(seq(sep, rule)));
}
