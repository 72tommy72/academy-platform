import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NextFunction, Request, Response } from 'express';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';
import { Events, OrderEvent, PayoutEvent } from 'src/common/events';
import { CacheService } from '../cache/cache.service';
import { JobsService } from '../jobs/jobs.service';

/**
 * Prometheus metrics, served at GET /metrics:
 *  - process: CPU, memory, event loop lag, GC (lms_process_*, lms_nodejs_*)
 *  - HTTP: request count and latency by method, route pattern and status
 *  - background jobs: queue sizes; cache: hits/misses
 *  - business: orders paid/refunded, payouts, revenue
 */
@Injectable()
export class MetricsService implements OnModuleDestroy {
  readonly registry = new Registry();

  private readonly httpDuration = new Histogram({
    name: 'lms_http_request_duration_seconds',
    help: 'HTTP request duration',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });

  private readonly ordersPaid = new Counter({
    name: 'lms_orders_paid_total',
    help: 'Orders paid',
    labelNames: ['provider', 'currency'] as const,
    registers: [this.registry],
  });

  private readonly revenue = new Counter({
    name: 'lms_revenue_total',
    help: 'Money received (major units, e.g. EGP)',
    labelNames: ['currency'] as const,
    registers: [this.registry],
  });

  private readonly ordersRefunded = new Counter({
    name: 'lms_orders_refunded_total',
    help: 'Orders refunded',
    labelNames: ['provider', 'currency'] as const,
    registers: [this.registry],
  });

  private readonly payouts = new Counter({
    name: 'lms_payouts_total',
    help: 'Instructor payouts by outcome',
    labelNames: ['status', 'currency'] as const,
    registers: [this.registry],
  });

  constructor(
    private readonly jobs: JobsService,
    private readonly cache: CacheService,
  ) {
    collectDefaultMetrics({ register: this.registry, prefix: 'lms_' });

    const jobService = this.jobs;
    new Gauge({
      name: 'lms_jobs',
      help: 'Background jobs by state (BullMQ)',
      labelNames: ['state'] as const,
      registers: [this.registry],
      async collect() {
        const counts = await jobService.counts();
        for (const [state, count] of Object.entries(counts)) {
          this.set({ state }, count);
        }
      },
    });

    new Counter({
      name: 'lms_jobs_failed_total',
      help: 'Background jobs that failed for good (all retries used), by job',
      labelNames: ['job'] as const,
      registers: [this.registry],
      collect() {
        this.reset();
        for (const [job, count] of jobService.failedTotals) {
          this.inc({ job }, count);
        }
      },
    });

    const cacheService = this.cache;
    new Gauge({
      name: 'lms_cache_operations',
      help: 'Cache lookups since start',
      labelNames: ['result'] as const,
      registers: [this.registry],
      collect() {
        this.set({ result: 'hit' }, cacheService.stats.hits);
        this.set({ result: 'miss' }, cacheService.stats.misses);
        this.set({ result: 'error' }, cacheService.stats.errors);
      },
    });
  }

  /** Express middleware timing every request (after the router matched it). */
  httpMiddleware() {
    return (req: Request, res: Response, next: NextFunction) => {
      const stop = this.httpDuration.startTimer();
      res.on('finish', () => {
        // The route pattern (/courses/:id), never the raw URL: bounded labels.
        const route = req.route as { path?: string } | undefined;
        stop({
          method: req.method,
          route: route?.path ? `${req.baseUrl}${route.path}` : 'unmatched',
          status: String(res.statusCode),
        });
      });
      next();
    };
  }

  @OnEvent(Events.ORDER_PAID)
  orderPaid(e: OrderEvent) {
    this.ordersPaid.inc({ provider: e.provider, currency: e.currency });
    if (e.total > 0) this.revenue.inc({ currency: e.currency }, e.total);
  }

  @OnEvent(Events.ORDER_REFUNDED)
  orderRefunded(e: OrderEvent) {
    this.ordersRefunded.inc({ provider: e.provider, currency: e.currency });
  }

  @OnEvent(Events.PAYOUT_PAID)
  payoutPaid(e: PayoutEvent) {
    this.payouts.inc({ status: 'paid', currency: e.currency });
  }

  @OnEvent(Events.PAYOUT_REJECTED)
  payoutRejected(e: PayoutEvent) {
    this.payouts.inc({ status: 'rejected', currency: e.currency });
  }

  onModuleDestroy() {
    this.registry.clear();
  }
}
