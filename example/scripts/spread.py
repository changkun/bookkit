"""The mean of a sample and the interval the note quotes for it.

    python3 scripts/spread.py 4.1 3.9 4.4 4.0 4.2
"""
import math
import sys


def mean(xs):
    return sum(xs) / len(xs)


def standard_error(xs):
    """The standard deviation of the mean: the sample's spread over the root of its size."""
    m = mean(xs)
    var = sum((x - m) ** 2 for x in xs) / (len(xs) - 1)
    return math.sqrt(var / len(xs))


def interval(xs, z=1.96):
    """A normal-approximation interval; too narrow for a sample this small (see the second note)."""
    m, se = mean(xs), standard_error(xs)
    return m - z * se, m + z * se


if __name__ == "__main__":
    xs = [float(a) for a in sys.argv[1:]]
    lo, hi = interval(xs)
    print(f"mean {mean(xs):.2f}, interval {lo:.2f} to {hi:.2f}")
