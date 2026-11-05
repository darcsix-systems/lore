---
title: Platform Architecture Reference
---

# Platform Architecture Reference

## Section 1: Overview

Section 1 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 1 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 1] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 500 | Per node |
| Queue depth | 128 | Applies before shedding |
| Retry budget | 2% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 1: reject once the queue passes its limit.
  return depth > 128;
}
```

## Section 2: Data Flow

Section 2 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 2 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 2] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 1000 | Per node |
| Queue depth | 256 | Applies before shedding |
| Retry budget | 4% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 2: reject once the queue passes its limit.
  return depth > 256;
}
```

## Section 3: Consistency Model

Section 3 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 3 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 3] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 1500 | Per node |
| Queue depth | 384 | Applies before shedding |
| Retry budget | 6% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 3: reject once the queue passes its limit.
  return depth > 384;
}
```

## Section 4: Capacity Limits

Section 4 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 4 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 4] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 2000 | Per node |
| Queue depth | 512 | Applies before shedding |
| Retry budget | 8% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 4: reject once the queue passes its limit.
  return depth > 512;
}
```

## Section 5: Failure Handling

Section 5 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 5 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 5] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 2500 | Per node |
| Queue depth | 640 | Applies before shedding |
| Retry budget | 10% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 5: reject once the queue passes its limit.
  return depth > 640;
}
```

## Section 6: Observability

Section 6 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 6 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 6] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 3000 | Per node |
| Queue depth | 768 | Applies before shedding |
| Retry budget | 12% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 6: reject once the queue passes its limit.
  return depth > 768;
}
```

## Section 7: Deployment

Section 7 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 7 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 7] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 3500 | Per node |
| Queue depth | 896 | Applies before shedding |
| Retry budget | 14% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 7: reject once the queue passes its limit.
  return depth > 896;
}
```

## Section 8: Security Boundaries

Section 8 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

### Behaviour

Section 8 describes how the service behaves under load, including the retry budget, the back-pressure signal and the ordering guarantees offered to clients. Operators should read it alongside the [capacity notes](#section-1-overview), because the limits interact in ways that are easy to miss when each is considered alone.

The latency budget follows $L_{p99} = \sum_{k=1}^{n} \frac{w_k}{\mu_k - \lambda_k}$ for each stage.

$$
A(t) = \int_{0}^{t} \rho(s)\,e^{-\gamma (t-s)}\,ds \quad\text{where}\quad \gamma > 0
$$

```mermaid
flowchart LR
  C[Client 8] --> G{Gateway}
  G -->|read| R[(Replica)]
  G -->|write| P[(Primary)]
  P --> R
```

| Limit | Default | Notes |
|---|---|---|
| Connections | 4000 | Per node |
| Queue depth | 1024 | Applies before shedding |
| Retry budget | 16% | Of successful requests |

```ts
export function shed(depth: number): boolean {
  // Section 8: reject once the queue passes its limit.
  return depth > 1024;
}
```

