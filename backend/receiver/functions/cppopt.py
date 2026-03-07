import numpy as np


def calculate_cppopt_with_curve(
    cpp_data: list[float],
    prx_data: list[float],
    *,
    min_bin_value: float | None = 40.0,
    max_bin_value: float | None = 120.0,
    bin_size: float = 5.0,
    min_bin_count_pct: float = 0.02,
    min_included_data_pct: float = 0.5,
    min_y_span: float = 0.2,
    enforce_y_min: float | None = -0.3,
    enforce_y_max: float | None = 0.6,
    use_error_weighting: bool = True,
    use_fullfit_error: bool = True,
    strict: bool = False,
    points: int = 160,
):
    """
    CPPopt from a quadratic fit (2nd degree polynomial) of PRx vs CPP.

    For stability and the expected U-shape visualization, the fit is performed on
    binned CPP values (bin centers with mean PRx per bin), not the raw scatter.

    Returns a dict with:
      - value (cppopt)
      - curve_x/curve_y (fitted polynomial over range)
      - binned_x/binned_y/binned_n/binned_err (mean PRx per CPP bin + error bars)
      - poly2 coefficients (a,b,c)
      - quality flags and errors
    """
    cpp_np = np.asarray(cpp_data, dtype=np.float64)
    prx_np = np.asarray(prx_data, dtype=np.float64)

    # Očištění od NaN
    valid_mask = ~np.isnan(cpp_np) & ~np.isnan(prx_np)
    cpp_valid = cpp_np[valid_mask]
    prx_valid = prx_np[valid_mask]

    if cpp_valid.size < 3:
        return {
            "valid": False,
            "reason": "not_enough_points",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": [],
            "binned_y": [],
            "binned_n": [],
            "binned_err": [],
            "poly2": {"a": float("nan"), "b": float("nan"), "c": float("nan")},
            "quality": {},
        }

    bs = float(bin_size) if float(bin_size) > 0 else 5.0
    lo = float(min_bin_value) if min_bin_value is not None else float(np.floor(np.min(cpp_valid) / bs) * bs)
    hi = float(max_bin_value) if max_bin_value is not None else float(np.ceil(np.max(cpp_valid) / bs) * bs)
    if hi <= lo:
        return {
            "valid": False,
            "reason": "invalid_bin_range",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": [],
            "binned_y": [],
            "binned_n": [],
            "binned_err": [],
            "poly2": {"a": float("nan"), "b": float("nan"), "c": float("nan")},
            "quality": {},
        }

    edges = np.arange(lo, hi + bs, bs, dtype=np.float64)
    idx = np.digitize(cpp_valid, edges)

    bx = []
    by = []
    bn = []
    be = []
    n_total = int(cpp_valid.size)
    min_bin_count = max(1, int(np.ceil(float(min_bin_count_pct) * n_total)))
    for i in range(1, len(edges)):
        m = idx == i
        if not np.any(m):
            continue
        n = int(np.sum(m))
        if n < min_bin_count:
            continue
        xs = cpp_valid[m]
        ys = prx_valid[m]
        bx.append(float(np.mean(xs)))
        by.append(float(np.mean(ys)))
        bn.append(n)
        # PRx error bar: standard error of the mean (SEM)
        sd = float(np.std(ys)) if n > 1 else 0.0
        sem = float(sd / np.sqrt(max(1, n)))
        be.append(sem)

    if len(bx) < 3:
        return {
            "valid": False,
            "reason": "not_enough_bins",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": bx,
            "binned_y": by,
            "binned_n": bn,
            "binned_err": be,
            "poly2": {"a": float("nan"), "b": float("nan"), "c": float("nan")},
            "quality": {"min_bin_count": min_bin_count, "n_total": n_total},
        }

    included_pct = float(len(bx)) / float(max(1, len(edges) - 1))
    if included_pct < float(min_included_data_pct) and strict:
        return {
            "valid": False,
            "reason": "insufficient_bin_coverage",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": bx,
            "binned_y": by,
            "binned_n": bn,
            "binned_err": be,
            "poly2": {"a": float("nan"), "b": float("nan"), "c": float("nan")},
            "quality": {"included_bins_pct": included_pct, "min_included_data_pct": float(min_included_data_pct)},
        }

    # Fit quadratic: prx = a*cpp^2 + b*cpp + c
    x_fit = np.asarray(bx, dtype=np.float64)
    y_fit = np.asarray(by, dtype=np.float64)
    if use_error_weighting:
        w = 1.0 / (np.asarray(be, dtype=np.float64) ** 2 + 1e-9)
        coeffs = np.polyfit(x_fit, y_fit, deg=2, w=w)
    else:
        coeffs = np.polyfit(x_fit, y_fit, deg=2)
    a, b, c = float(coeffs[0]), float(coeffs[1]), float(coeffs[2])
    if not np.isfinite(a) or not np.isfinite(b) or not np.isfinite(c):
        return {
            "valid": False,
            "reason": "polyfit_failed",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": bx,
            "binned_y": by,
            "binned_n": bn,
            "binned_err": be,
            "poly2": {"a": a, "b": b, "c": c},
            "quality": {},
        }

    x_min = float(np.min(bx))
    x_max = float(np.max(bx))
    if x_max <= x_min:
        return {
            "valid": False,
            "reason": "degenerate_x_range",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": bx,
            "binned_y": by,
            "binned_n": bn,
            "binned_err": be,
            "poly2": {"a": a, "b": b, "c": c},
            "quality": {},
        }

    # Compute cppopt as minimum of fitted curve over observed range.
    # In strict mode we require a convex parabola (U-shape). In flex mode we still
    # compute the best (min PRx) CPP within the range even if the fit is non-parabolic.
    non_parabolic = not (a > 0)
    if non_parabolic and strict:
        return {
            "valid": False,
            "reason": "non_parabolic_fit",
            "value": float("nan"),
            "curve_x": [],
            "curve_y": [],
            "binned_x": bx,
            "binned_y": by,
            "binned_n": bn,
            "binned_err": be,
            "poly2": {"a": a, "b": b, "c": c},
            "quality": {},
        }

    n = int(points) if int(points) > 10 else 10
    xs = np.linspace(x_min, x_max, n, dtype=np.float64)
    ys = np.polyval(coeffs, xs).astype(np.float64)
    cppopt = float(xs[int(np.nanargmin(ys))]) if ys.size else float("nan")
    curve_x = xs.astype(float).tolist()
    curve_y = ys.astype(float).tolist()

    y_span = float(np.nanmax(ys) - np.nanmin(ys)) if ys.size else 0.0
    if y_span < float(min_y_span) and strict:
        return {
            "valid": False,
            "reason": "too_flat",
            "value": float("nan"),
            "curve_x": curve_x,
            "curve_y": curve_y,
            "binned_x": bx,
            "binned_y": by,
            "binned_n": bn,
            "binned_err": be,
            "poly2": {"a": a, "b": b, "c": c},
            "quality": {"y_span": y_span, "min_y_span": float(min_y_span)},
        }

    if enforce_y_min is not None and enforce_y_max is not None and strict:
        y_min = float(np.nanmin(ys)) if ys.size else float("nan")
        y_max = float(np.nanmax(ys)) if ys.size else float("nan")
        # Reject if the entire curve is outside the y region.
        if np.isfinite(y_min) and np.isfinite(y_max):
            if y_max < float(enforce_y_min) or y_min > float(enforce_y_max):
                return {
                    "valid": False,
                    "reason": "outside_y_region",
                    "value": float("nan"),
                    "curve_x": curve_x,
                    "curve_y": curve_y,
                    "binned_x": bx,
                    "binned_y": by,
                    "binned_n": bn,
                    "binned_err": be,
                    "poly2": {"a": a, "b": b, "c": c},
                    "quality": {"y_min": y_min, "y_max": y_max, "enforce_y_min": float(enforce_y_min), "enforce_y_max": float(enforce_y_max)},
                }

    # Fit errors (bin-level and optional full-fit error against raw points)
    y_hat_bins = np.polyval(coeffs, x_fit).astype(np.float64)
    fit_error = float(np.mean(np.abs(y_hat_bins - y_fit)))
    full_fit_error = None
    if use_fullfit_error:
        y_hat_full = np.polyval(coeffs, cpp_valid).astype(np.float64)
        full_fit_error = float(np.mean(np.abs(y_hat_full - prx_valid)))

    reason = "ok" if not non_parabolic else "non_parabolic_fit"

    return {
        "valid": True,
        "reason": reason,
        "value": float(cppopt),
        "curve_x": curve_x,
        "curve_y": curve_y,
        "binned_x": bx,
        "binned_y": by,
        "binned_n": bn,
        "binned_err": be,
        "poly2": {"a": a, "b": b, "c": c},
        "quality": {
            "included_bins_pct": included_pct,
            "min_bin_count": min_bin_count,
            "fit_error": fit_error,
            "full_fit_error": full_fit_error,
            "use_error_weighting": bool(use_error_weighting),
            "use_fullfit_error": bool(use_fullfit_error),
            "non_parabolic": bool(non_parabolic),
        },
    }