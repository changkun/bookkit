# 1. A mean and its spread

Code: [`scripts/spread.py`](../scripts/spread.py)

Five runs of the same job took 4.1, 3.9, 4.4, 4.0, and 4.2 seconds. The note
reports one number for them, and says how far that number can be trusted.

## The mean

The mean of the five runs is 4.12 seconds. On its own it hides how much the
runs disagree: a sample of 4.12, 4.12, 4.12, 4.12, 4.12 has the same mean.

| Run | Seconds | Distance from the mean |
|---|---|---|
| 1 | 4.1 | -0.02 |
| 2 | 3.9 | -0.22 |
| 3 | 4.4 | +0.28 |
| 4 | 4.0 | -0.12 |
| 5 | 4.2 | +0.08 |

## The spread

The standard error of the mean is the sample's standard deviation over the
square root of its size, $s / \sqrt{n}$. Here it is 0.086 seconds.

```sh
python3 scripts/spread.py 4.1 3.9 4.4 4.0 4.2
```

    mean 4.12, interval 3.95 to 4.29

![The five runs as dots on a line from 3.8 to 4.5 seconds, the mean as a vertical line, and the interval as a bar under them](figures/runs.svg)

The interval is computed in [`interval`](../scripts/spread.py#L20). What it
leaves out is the subject of [the second note](02-compare.md).
