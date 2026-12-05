"""
موتور محاسبه‌ی فرمول امن.

- یک زبان Expression محدود و ایمن (عدد، متغیر، عملگرها و توابع مجاز).
- بدون `eval`/`exec`؛ با lexer + parser دستی و ارزیابی AST.
- متغیرها به صورت `name` (ورودی اضافه/خروجی) یا `position.input` (ورودی موقعیت) پشتیبانی می‌شوند.
- متد `variables(expr)` متغیرهای استفاده‌شده را برمی‌گرداند (برای Validation).
- خطاها از نوع `FormulaError` هستند.
"""

import math
import re

__all__ = [
    "FormulaError",
    "LOOKUP_FUNCTIONS",
    "AGG_FUNCTIONS",
    "norm_text",
    "validate_expr",
    "compile_expr",
    "variables",
    "analyze_variables",
    "evaluate",
    "evaluate_ast",
    "FormulaParser",
]


class FormulaError(ValueError):
    """خطای مربوط به فرمول (پارس، متغیر، محاسبه)."""


MAX_EXPR_LEN = 2000
MAX_TOKENS = 300
MAX_POWER_EXP = 10000
MAX_POWER_BASE = 1e6


def _round(x, ndigits=None):
    if ndigits is None:
        return round(x)
    return round(x, int(ndigits))


_FUNCTIONS = {
    "abs": abs,
    "sqrt": lambda x: math.sqrt(x) if x >= 0 else _domain(),
    "cbrt": lambda x: math.copysign(abs(x) ** (1 / 3), x),
    "pow": pow,
    "min": min,
    "max": max,
    "round": _round,
    "floor": math.floor,
    "ceil": math.ceil,
    "log": math.log,
    "log10": math.log10,
    "exp": math.exp,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "asin": math.asin,
    "acos": math.acos,
    "atan": math.atan,
    "atan2": math.atan2,
    "sign": lambda x: (x > 0) - (x < 0),
    "if": lambda cond, a, b: a if cond != 0 else b,
}

_FUNCTION_ARITY = {
    "abs": (1, 1),
    "sqrt": (1, 1),
    "cbrt": (1, 1),
    "pow": (2, 2),
    "min": (1, None),
    "max": (1, None),
    "round": (1, 2),
    "floor": (1, 1),
    "ceil": (1, 1),
    "log": (1, 2),
    "log10": (1, 1),
    "exp": (1, 1),
    "sin": (1, 1),
    "cos": (1, 1),
    "tan": (1, 1),
    "asin": (1, 1),
    "acos": (1, 1),
    "atan": (1, 1),
    "atan2": (2, 2),
    "sign": (1, 1),
    "if": (3, 3),
}

LOOKUP_FUNCTIONS = {
    "lookup": (1, None),
    "lookup_last": (1, None),
    "lookup_first": (1, None),
    "lookup_sum": (1, None),
    "lookup_avg": (1, None),
    "lookup_min": (1, None),
    "lookup_max": (1, None),
    "lookup_count": (1, None),
    "lookup_or": (2, None),
}

AGG_FUNCTIONS = {
    "agg_sum": (1, None),
    "agg_avg": (1, None),
    "agg_min": (1, None),
    "agg_max": (1, None),
    "agg_count": (0, None),
}

_DIGIT_TRANS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_EXTRA_SPACE_RE = re.compile(r"[\s\u200c\u200d\u200e\u200f\ufeff]+")


def norm_text(value, strip_all_spaces=True):
    """نرمال‌سازی متن برای تطبیق: تبدیل ارقام و حروف فارسی/عربی و (پیش‌فرض) حذف فاصله‌ها و نیم‌فاصله‌های اضافی."""
    s = str(value).translate(_DIGIT_TRANS).replace("ي", "ی").replace("ك", "ک").strip()
    if strip_all_spaces:
        s = _EXTRA_SPACE_RE.sub("", s)
    return s


def _norm_text(value, strip_all_spaces=True):
    return norm_text(value, strip_all_spaces=strip_all_spaces)


def _compare_values(op, left, right):
    if left is None or right is None:
        return 0.0
    if isinstance(left, bool) or isinstance(right, bool):
        raise FormulaError("مقدار بولی مجاز نیست.")
    if isinstance(left, str) or isinstance(right, str):
        if isinstance(left, (int, float)) or isinstance(right, (int, float)):
            num_val = left if isinstance(left, (int, float)) else right
            str_val = right if isinstance(left, (int, float)) else left
            try:
                parsed = float(_norm_text(str_val, strip_all_spaces=False))
                if math.isinf(parsed) or math.isnan(parsed):
                    raise ValueError
                if isinstance(left, str):
                    left_cmp, right_cmp = parsed, float(num_val)
                else:
                    left_cmp, right_cmp = float(num_val), parsed
            except ValueError:
                if op == "==":
                    return 0.0
                if op == "!=":
                    return 1.0
                raise FormulaError("امکان مقایسه عددی بین عدد و متن وجود ندارد.")
        else:
            left_cmp, right_cmp = _norm_text(left), _norm_text(right)
    else:
        left_cmp, right_cmp = _num(left), _num(right)

    if op == "==":
        return 1.0 if left_cmp == right_cmp else 0.0
    if op == "!=":
        return 1.0 if left_cmp != right_cmp else 0.0
    if op == "<":
        return 1.0 if left_cmp < right_cmp else 0.0
    if op == "<=":
        return 1.0 if left_cmp <= right_cmp else 0.0
    if op == ">":
        return 1.0 if left_cmp > right_cmp else 0.0
    if op == ">=":
        return 1.0 if left_cmp >= right_cmp else 0.0
    raise FormulaError(f"عملگر مقایسه ناشناخته «{op}».")


def _domain():
    raise FormulaError("مقدار ورودی تابع خارج از دامنه‌ی تعریف است.")


def _num(value):
    if isinstance(value, bool):
        raise FormulaError("مقدار بولی مجاز نیست.")
    if isinstance(value, (int, float)):
        if math.isinf(value) or math.isnan(value):
            raise FormulaError("نتیجه فرمول نامعتبر است (بی‌نهایت/نامشخص).")
        return float(value)
    raise FormulaError(f"مقدار «{value!r}» عددی نیست.")


def _check_number_token(raw):
    try:
        v = float(raw)
    except ValueError:
        raise FormulaError(f"عدد نامعتبر «{raw}» در فرمول.")
    if math.isinf(v) or math.isnan(v):
        raise FormulaError(f"عدد «{raw}» خارج از محدوده مجاز است.")
    if len(raw) > 30:
        raise FormulaError(f"عدد «{raw[:30]}…» بیش از حد طولانی است.")
    return v


def _safe_pow(a, b):
    if abs(b) > MAX_POWER_EXP:
        raise FormulaError(f"توان «{b:g}» خارج از محدوده مجاز (±{MAX_POWER_EXP}) است.")
    if abs(a) > MAX_POWER_BASE and abs(b) > 100:
        raise FormulaError("پایه و توان هم‌زمان بیش از حد بزرگ هستند.")
    if a == 0 and b < 0:
        raise FormulaError("توان منفی برای پایه صفر مجاز نیست.")
    try:
        r = pow(a, b)
    except OverflowError:
        raise FormulaError("نتیجه توان خارج از محدوده عددی است.")
    except ValueError as e:
        raise FormulaError(f"توان نامعتبر: {e}")
    if math.isinf(r) or math.isnan(r):
        raise FormulaError("نتیجه توان نامعتبر است (بی‌نهایت/نامشخص).")
    return r


_TOKEN_RE = re.compile(
    r"""
        (?P<NUMBER>\d+\.\d+|\d+\.|\.\d+|\d+)
      | (?P<NAME>[A-Za-z_\u0600-\u06FF][A-Za-z0-9_\u0600-\u06FF]*)
      | (?P<OP>[+\-*/%^(),.<>=!])
    """,
    re.VERBOSE,
)


class Token:
    __slots__ = ("kind", "value")

    def __init__(self, kind, value):
        self.kind = kind
        self.value = value


def _tokenize(expr):
    expr = str(expr)
    if len(expr) > MAX_EXPR_LEN:
        raise FormulaError(f"طول فرمول بیش از حد مجاز ({MAX_EXPR_LEN} کاراکتر) است.")
    tokens = []
    pos = 0
    n = len(expr)
    while pos < n:
        ch = expr[pos]
        if ch.isspace():
            pos += 1
            continue
        if ch in ('"', "'"):
            quote = ch
            pos += 1
            chars = []
            closed = False
            while pos < n:
                c = expr[pos]
                if c == "\\":
                    pos += 1
                    if pos >= n:
                        break
                    chars.append(expr[pos])
                    pos += 1
                elif c == quote:
                    closed = True
                    pos += 1
                    break
                else:
                    chars.append(c)
                    pos += 1
            if not closed:
                raise FormulaError("رشته در فرمول بسته نشده است (نقل‌قول باز).")
            tokens.append(Token("STR", "".join(chars)))
            if len(tokens) > MAX_TOKENS:
                raise FormulaError(f"فرمول بیش از حد طولانی است (بیش از {MAX_TOKENS} توکن).")
            continue
        m = _TOKEN_RE.match(expr, pos)
        if not m or m.end() == pos:
            excerpt = expr[pos : pos + 20].split("\n")[0]
            raise FormulaError(f"کاراکتر نامعتبر در فرمول: «{ch}» (حوالی «{excerpt}…»)")
        kind = m.lastgroup
        if kind == "NUMBER":
            raw = m.group(kind)
            val = _check_number_token(raw)
            after = m.end()
            if after < n and expr[after].isalpha():
                bad = raw + re.match(r"[A-Za-z0-9_\u0600-\u06FF]+", expr[after:]).group(0)
                raise FormulaError(f"عدد و نام به هم چسبیده‌اند: «{bad}» — بین آن‌ها عملگر بگذارید (مثلا «{raw}*{bad[len(raw):]}»).")
            tokens.append(Token("NUM", val))
        elif kind == "NAME":
            tokens.append(Token("NAME", m.group(kind)))
        else:
            tokens.append(Token("OP", m.group(kind)))
        pos = m.end()
        if len(tokens) > MAX_TOKENS:
            raise FormulaError(f"فرمول بیش از حد طولانی است (بیش از {MAX_TOKENS} توکن).")
    tokens.append(Token("EOF", None))
    return tokens


class Node:
    __slots__ = ("kind", "value", "left", "right")

    def __init__(self, kind, value=None, left=None, right=None):
        self.kind = kind
        self.value = value
        self.left = left
        self.right = right


class FormulaParser:
    """تجزیه‌ی عبارت به AST. خروجی متغیرها از طریق `variables()` استخراج می‌شود."""

    def __init__(self, expr):
        expr = str(expr).strip()
        if not expr:
            raise FormulaError("فرمول خالی است.")
        self.expr = expr
        self.tokens = _tokenize(expr)
        self.index = 0

    def _peek(self):
        return self.tokens[self.index]

    def _next(self):
        tok = self.tokens[self.index]
        self.index += 1
        return tok

    def _expect_op(self, op):
        tok = self._next()
        if tok.kind != "OP" or tok.value != op:
            raise FormulaError(
                f"در فرمول عبارت «{op}» مورد انتظار بود اما «{tok.value}» آمده است."
            )

    def _expect_name(self):
        tok = self._next()
        if tok.kind != "NAME":
            raise FormulaError("نام متغیر/تابع مورد انتظار بود.")
        return tok.value

    def parse(self):
        node = self._comparison()
        if self._peek().kind != "EOF":
            tok = self._peek()
            raise FormulaError(f"عبارت اضافی در انتهای فرمول یافت شد: «{tok.value}».")
        return node

    def _comparison(self):
        node = self._additive()
        while True:
            tok = self._peek()
            if tok.kind == "OP" and tok.value in ("<", ">"):
                self._next()
                op = tok.value
                nxt = self._peek()
                if nxt.kind == "OP" and nxt.value == "=":
                    self._next()
                    op += "="
                node = Node("BINOP", op, node, self._additive())
            elif tok.kind == "OP" and tok.value in ("=", "!"):
                self._next()
                nxt = self._peek()
                if not (nxt.kind == "OP" and nxt.value == "="):
                    raise FormulaError("عملگر مقایسه ناقص است — باید «==» یا «!=» باشد.")
                self._next()
                op = "==" if tok.value == "=" else "!="
                node = Node("BINOP", op, node, self._additive())
            else:
                break
        return node

    def _additive(self):
        node = self._multiplicative()
        while True:
            tok = self._peek()
            if tok.kind == "OP" and tok.value in ("+", "-"):
                self._next()
                node = Node("BINOP", tok.value, node, self._multiplicative())
            else:
                break
        return node

    def _multiplicative(self):
        node = self._unary()
        while True:
            tok = self._peek()
            if tok.kind == "OP" and tok.value in ("*", "/", "%"):
                self._next()
                node = Node("BINOP", tok.value, node, self._unary())
            else:
                break
        return node

    def _unary(self):
        tok = self._peek()
        if tok.kind == "OP" and tok.value in ("+", "-"):
            self._next()
            return Node("UNARY", tok.value, self._unary())
        return self._power()

    def _power(self):
        node = self._primary()
        tok = self._peek()
        if tok.kind == "OP" and tok.value == "^":
            self._next()
            node = Node("BINOP", "^", node, self._unary())
        return node

    def _primary(self):
        tok = self._peek()
        if tok.kind == "NUM":
            self._next()
            return Node("NUM", tok.value)
        if tok.kind == "STR":
            self._next()
            return Node("STR", tok.value)
        if tok.kind == "OP" and tok.value == "(":
            self._next()
            if self._peek().kind == "OP" and self._peek().value == ")":
                raise FormulaError("پرانتز خالی «()» مجاز نیست.")
            node = self._comparison()
            self._expect_op(")")
            return node
        if tok.kind == "NAME":
            name = self._expect_name()
            parts = [name]
            while True:
                tok = self._peek()
                if tok.kind == "OP" and tok.value == ".":
                    self._next()
                    nxt = self._peek()
                    if nxt.kind != "NAME":
                        raise FormulaError(f"بعد از نقطه «.» در «{'.'.join(parts)}.» نام متغیر مورد انتظار است.")
                    parts.append(self._expect_name())
                    if len(parts) > 3:
                        raise FormulaError(f"مسیر متغیر «{'.'.join(parts)}» نامعتبر است — حداکثر دو نقطه مجاز است (مثلا «tab.out.key»).")
                else:
                    break
            if self._peek().kind == "OP" and self._peek().value == "(":
                self._next()
                args = []
                if not (self._peek().kind == "OP" and self._peek().value == ")"):
                    args.append(self._comparison())
                    while self._peek().kind == "OP" and self._peek().value == ",":
                        self._next()
                        if self._peek().kind == "OP" and self._peek().value == ")":
                            raise FormulaError(f"ویرگول اضافی قبل از «)» در فراخوانی تابع «{parts[0]}».")
                        args.append(self._comparison())
                self._expect_op(")")
                fn_lower = parts[0].lower()
                if len(parts) == 1 and fn_lower in LOOKUP_FUNCTIONS:
                    lo, hi = LOOKUP_FUNCTIONS[fn_lower]
                    if len(args) < lo or (hi is not None and len(args) > hi):
                        raise FormulaError(
                            f"تابع «{fn_lower}» حداقل {lo} آرگومان می‌خواهد ولی {len(args)} داده شده."
                        )
                    target_idx = 1 if fn_lower == "lookup_or" else 0
                    target_node = args[target_idx]
                    if target_node.kind != "VAR":
                        raise FormulaError(
                            f"آرگومان هدف در تابع «{fn_lower}» باید نام فیلد تب مقصد (مثلاً goods_list.price) باشد."
                        )
                    if fn_lower != "lookup_count" and "." not in target_node.value:
                        raise FormulaError(
                            f"آرگومان هدف در تابع «{fn_lower}» باید به شکل «کلیدتب.کلیدفیلد» باشد."
                        )
                    return Node("CALL", fn_lower, left=args)
                if len(parts) == 1 and fn_lower in AGG_FUNCTIONS:
                    lo, hi = AGG_FUNCTIONS[fn_lower]
                    if len(args) < lo or (hi is not None and len(args) > hi):
                        raise FormulaError(
                            f"تابع «{fn_lower}» حداقل {lo} آرگومان می‌خواهد ولی {len(args)} داده شده."
                        )
                    if fn_lower != "agg_count" and args[0].kind != "VAR":
                        raise FormulaError(
                            f"آرگومان اول تابع «{fn_lower}» باید نام فیلد عددی باشد (مثلاً in.stop_hours یا out.total)."
                        )
                    return Node("CALL", fn_lower, left=args)
                if len(parts) != 1 or parts[0] not in _FUNCTIONS:
                    allowed_fns = sorted(set(_FUNCTIONS) | set(LOOKUP_FUNCTIONS) | set(AGG_FUNCTIONS))
                    raise FormulaError(f"تابع ناشناخته «{parts[0]}» در فرمول — توابع مجاز: {', '.join(allowed_fns)}.")
                lo, hi = _FUNCTION_ARITY[parts[0]]
                if hi is None:
                    if len(args) < lo:
                        raise FormulaError(f"تابع «{parts[0]}» حداقل {lo} آرگومان می‌خواهد ولی {len(args)} داده شده.")
                elif not (lo <= len(args) <= hi):
                    if lo == hi:
                        raise FormulaError(f"تابع «{parts[0]}» دقیقا {lo} آرگومان می‌خواهد ولی {len(args)} داده شده.")
                    raise FormulaError(f"تابع «{parts[0]}» بین {lo} تا {hi} آرگومان می‌خواهد ولی {len(args)} داده شده.")
                return Node("CALL", parts[0], left=args)
            if len(parts) == 2 and not re.match(r"^[A-Za-z_\u0600-\u06FF][A-Za-z0-9_\u0600-\u06FF]*$", parts[1]):
                raise FormulaError(f"نام متغیر «{parts[1]}» در «{'.'.join(parts)}» نامعتبر است.")
            return Node("VAR", ".".join(parts))
        raise FormulaError(f"عبارت نامعتبر در فرمول: «{tok.value}» — عدد، متغیر یا «(» مورد انتظار بود.")

    def variables(self):
        """متغیرهای استفاده‌شده در فرمول (مسیر کامل) را برمی‌گرداند."""
        found = []

        def walk(node):
            if isinstance(node, list):
                for child in node:
                    walk(child)
                return
            if node is None:
                return
            if node.kind == "VAR":
                found.append(node.value)
            walk(node.left)
            walk(node.right)

        ast = self.parse()
        walk(ast)
        return found

    def analyze(self):
        """استخراج متغیرهای مستقیم، lookup و تجمیع‌های شرطی برای اعتبارسنجی."""
        direct_vars = set()
        lookups = []
        aggs = []

        def collect_vars(node, out_set, forbid_lookup=False):
            if isinstance(node, list):
                for child in node:
                    collect_vars(child, out_set, forbid_lookup=forbid_lookup)
                return
            if node is None:
                return
            if node.kind == "CALL" and (node.value in LOOKUP_FUNCTIONS or node.value in AGG_FUNCTIONS):
                if forbid_lookup:
                    raise FormulaError(f"استفاده تودرتو از تابع «{node.value}» در شرط مجاز نیست.")
            if node.kind == "VAR":
                out_set.add(node.value)
            collect_vars(node.left, out_set, forbid_lookup=forbid_lookup)
            collect_vars(node.right, out_set, forbid_lookup=forbid_lookup)

        def walk(node):
            if isinstance(node, list):
                for child in node:
                    walk(child)
                return
            if node is None:
                return
            if node.kind == "CALL" and node.value in LOOKUP_FUNCTIONS:
                args = node.left or []
                default_vars = set()
                if node.value == "lookup_or":
                    walk(args[0])
                    collect_vars(args[0], default_vars)
                    target_idx = 1
                else:
                    target_idx = 0
                target_var = args[target_idx].value
                cond_vars = set()
                for cond_node in args[target_idx + 1 :]:
                    collect_vars(cond_node, cond_vars, forbid_lookup=True)
                lookups.append({
                    "func": node.value,
                    "target": target_var,
                    "cond_vars": cond_vars,
                    "default_vars": default_vars,
                })
                return
            if node.kind == "CALL" and node.value in AGG_FUNCTIONS:
                args = node.left or []
                has_target = node.value != "agg_count"
                target_var = args[0].value if (has_target and args) else None
                cond_nodes = args[1:] if has_target else args
                cond_vars = set()
                for cond_node in cond_nodes:
                    collect_vars(cond_node, cond_vars, forbid_lookup=True)
                aggs.append({
                    "func": node.value,
                    "target": target_var,
                    "cond_vars": cond_vars,
                })
                return
            if node.kind == "VAR":
                direct_vars.add(node.value)
            walk(node.left)
            walk(node.right)

        ast = self.parse()
        walk(ast)
        return {"direct_vars": direct_vars, "lookups": lookups, "aggs": aggs}

    def evaluate(self, env, lookup_resolver=None):
        ast = self.parse()
        return _num(_eval_ast(ast, env, lookup_resolver=lookup_resolver))


def _eval_ast(node, env, lookup_resolver=None, missing_as_none=False):
    kind = node.kind
    if kind == "NUM":
        return node.value
    if kind == "STR":
        return node.value
    if kind == "VAR":
        if node.value not in env:
            if missing_as_none:
                return None
            raise FormulaError(f"متغیر «{node.value}» در این آنالیز وجود ندارد — مقدار ورودی آن ثبت نشده است.")
        val = env[node.value]
        if val is None:
            if missing_as_none:
                return None
            raise FormulaError(f"مقدار متغیر «{node.value}» خالی است.")
        if isinstance(val, bool):
            raise FormulaError("مقدار بولی مجاز نیست.")
        if isinstance(val, str):
            return val
        return _num(val)
    if kind == "UNARY":
        v = _num(_eval_ast(node.left, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none))
        return -v if node.value == "-" else v
    if kind == "BINOP":
        op = node.value
        if op in ("==", "!=", "<", "<=", ">", ">="):
            left = _eval_ast(node.left, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none)
            right = _eval_ast(node.right, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none)
            return _compare_values(op, left, right)
        left = _num(_eval_ast(node.left, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none))
        right = _num(_eval_ast(node.right, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none))
        if op == "+":
            r = left + right
        elif op == "-":
            r = left - right
        elif op == "*":
            r = left * right
        elif op == "/":
            if right == 0:
                raise FormulaError("تقسیم بر صفر در فرمول.")
            r = left / right
        elif op == "%":
            if right == 0:
                raise FormulaError("تقسیم بر صفر در فرمول (باقیمانده).")
            r = left % right
        elif op == "^":
            return _safe_pow(left, right)
        else:
            raise FormulaError(f"عملگر ناشناخته «{op}».")
        if math.isinf(r) or math.isnan(r):
            raise FormulaError("نتیجه عمل حسابی نامعتبر است (بی‌نهایت/نامشخص).")
        return r
    if kind == "CALL":
        if node.value in LOOKUP_FUNCTIONS or node.value in AGG_FUNCTIONS:
            if lookup_resolver is None:
                raise FormulaError(f"تابع «{node.value}» در این بخش پشتیبانی نمی‌شود.")
            eval_fn = lambda sub_node, sub_env, man=False: _eval_ast(  # noqa: E731
                sub_node, sub_env, lookup_resolver=lookup_resolver, missing_as_none=man
            )
            return _num(lookup_resolver(node.value, node.left, env, eval_fn))
        if node.value == "if":
            cond_val = _num(_eval_ast(node.left[0], env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none))
            branch = node.left[1] if cond_val != 0 else node.left[2]
            return _num(_eval_ast(branch, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none))
        fn = _FUNCTIONS[node.value]
        args = [
            _num(_eval_ast(a, env, lookup_resolver=lookup_resolver, missing_as_none=missing_as_none))
            for a in node.left
        ]
        try:
            res = fn(*args)
        except FormulaError:
            raise
        except (ValueError, ZeroDivisionError, OverflowError) as e:
            raise FormulaError(f"خطا در محاسبه‌ی تابع «{node.value}»: {e}")
        except Exception as e:
            raise FormulaError(f"خطا در تابع «{node.value}»: {type(e).__name__}: {e}")
        return _num(res)
    raise FormulaError("گره ناشناخته در فرمول.")


def compile_expr(expr):
    """تجزیه‌ی یک‌باره فرمول به AST برای ارزیابی سریع روی تعداد زیاد رکورد."""
    return FormulaParser(str(expr).strip()).parse()


def evaluate_ast(ast, env, lookup_resolver=None):
    """ارزیابی امن AST از پیش کامپایل‌شده."""
    return _num(_eval_ast(ast, env, lookup_resolver=lookup_resolver))


def validate_expr(expr):
    """اعتبارسنجی نحوی فرمول؛ در صورت نامعتبر FormulaError پرتاب می‌کند."""
    s = str(expr).strip() if expr is not None else ""
    if not s:
        raise FormulaError("فرمول خالی است.")
    FormulaParser(s).parse()


def variables(expr):
    """متغیرهای استفاده‌شده در فرمول را برمی‌گرداند (لیست مسیر کامل)."""
    return FormulaParser(str(expr).strip()).variables()


def analyze_variables(expr):
    """تحلیل ساختار متغیرهای فرمول (شامل متغیرهای مستقیم و فراخوانی‌های lookup)."""
    return FormulaParser(str(expr).strip()).analyze()


def evaluate(expr, env, lookup_resolver=None):
    """ارزیابی امن فرمول با محیط مقادیر (dict از نام متغیر به عدد)."""
    return FormulaParser(str(expr).strip()).evaluate(env, lookup_resolver=lookup_resolver)
