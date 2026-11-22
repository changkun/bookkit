# 2. Comparing two samples

Code: [`scripts/spread.py`](../scripts/spread.py)

[The first note](01-measure.md) gave one job a mean of 4.12 seconds and an
interval from 3.95 to 4.29. A change to the job is tried, and five more runs
take 3.8, 4.0, 3.7, 3.9, and 3.9 seconds: a mean of 3.86.

## Is it faster

The two intervals overlap a little, 3.95 to 4.29 against 3.76 to 3.96. That
alone does not settle the question: the right comparison is of the difference
between the means with the spread of that difference.

```python
from spread import mean, standard_error

before = [4.1, 3.9, 4.4, 4.0, 4.2]
after = [3.8, 4.0, 3.7, 3.9, 3.9]
diff = mean(before) - mean(after)
se = (standard_error(before) ** 2 + standard_error(after) ** 2) ** 0.5
print(f"{diff:.2f} seconds faster, give or take {1.96 * se:.2f}")
```

The difference is 0.26 seconds, give or take 0.20: faster, by an amount the
sample pins down poorly.

## What the interval leaves out

With five runs, 1.96 is too small a multiplier; the $t$ distribution with four
degrees of freedom asks for 2.78. And the runs were made one after another on
one machine, so they are less independent than the formula assumes.
