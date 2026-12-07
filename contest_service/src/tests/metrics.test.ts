
import express from 'express';
import request from 'supertest';
import { jest } from '@jest/globals';

const incMock = jest.fn();
const decMock = jest.fn();
const observeMock = jest.fn();
const setMock = jest.fn();

jest.mock('prom-client', () => ({
  Counter: jest.fn(() => ({ inc: incMock })),
  Histogram: jest.fn(() => ({ observe: observeMock })),
  Gauge: jest.fn(() => ({ inc: incMock, dec: decMock, set: setMock })),
  collectDefaultMetrics: jest.fn(),
  register: {
    contentType: 'text/plain',
    metrics: (jest.fn() as MockedFunction<(arg ?: any) => any>).mockResolvedValue('metric-data'),
  },
}));

import promClient from 'prom-client';
import { requestCounterFunction, getMetrics } from '../routes/metrics';
import type { MockedFunction } from 'jest-mock';

describe('requestCounterFunction', () => {
  let res : any;
  let next : any;

  beforeEach(() => {
    jest.clearAllMocks();

    next = jest.fn();

    res = {
      statusCode: 200,
      once: jest.fn((event, handler) => {
        if (event === 'finish') res._finish = handler;
      }),
    };
  });

  test('использует req.route.path если он есть', () => {
    const req = {
      method: 'GET',
      route: { path: '/users/:id' },
      path: '/ignored',
    };

    requestCounterFunction(req as any, res, next);
    res._finish();

    expect(incMock).toHaveBeenCalledWith({
      method: 'GET',
      route: '/users/:id',
      status_code: '200',
    });
  });

  test('использует req.path если req.route нет', () => {
    const req = {
      method: 'POST',
      path: '/plain-path',
      route: undefined,
    };

    requestCounterFunction(req as any, res, next);
    res._finish();

    expect(incMock).toHaveBeenCalledWith({
      method: 'POST',
      route: 'unmatched',
      status_code: '200',
    });
  });
});

describe('getMetrics', () => {
  test('возвращает metrics и выставляет заголовок', async () => {
    const res = {
      set: jest.fn(),
      end: jest.fn(),
    };

    await getMetrics({} as any, res as any);

    expect(res.set).toHaveBeenCalledWith('Content-Type', 'text/plain');
    expect(res.end).toHaveBeenCalledWith('metric-data');
  });
});

