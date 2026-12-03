
import request from 'supertest'
import express from 'express'

jest.mock('uuid', () => ({
  v4: jest.fn(),
  validate: jest.fn()
}));

jest.mock('../sql/createSubmission', () => ({
  createSubmission: jest.fn()
}));

jest.mock('../logger/logger', () => ({
  info: jest.fn(),
  error: jest.fn()
}));

import { v4 as uuidv4 } from 'uuid';
import { createSubmission } from '../sql/createSubmission';
import { PostSubmissionHandler } from '../controllers/submissionController';
import { error } from 'node:console';

const mockReq = (body : any) => ({ body });
const mockRes = () => {
  const res : any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

test('stores the programming language and preserves code whitespace', async () => {
    (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');
    const text = '    print(42)\n';
    const res = mockRes();
    await PostSubmissionHandler(mockReq({ task_id: 'task', student_id: 'user', text, language: 'python3' }), res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(createSubmission).toHaveBeenCalledWith(expect.objectContaining({ language: 'python3', text }), expect.anything());
});

test('rejects an unknown submission language', async () => {
    const res = mockRes();
    await PostSubmissionHandler(mockReq({ task_id: 'task', student_id: 'user', text: 'code', language: 'unknown' }), res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid language value' });
});

describe('POST /api/submission', () => {

    test('возвращает 400 если text пустой', async () => {

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: '   '
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: 'Invalid input data' });
    });


    test('возвращает 400 если verdict некорректный', async () => {

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'answer',
            verdict: 'BAD'
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: 'Invalid verdict value: BAD' });
    });

    
    test('создаёт submission и возвращает 201', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world',
            verdict: 'OK'
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.text).toBe('hello world');
        expect(sent.submission_id).toBe('new-submission-id');
    });

    test('В text можно вставить массив строк', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: ['hello world', 'hello world 2'],
            verdict: 'OK'
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.text).toEqual(['hello world', 'hello world 2']);
        expect(sent.submission_id).toBe('new-submission-id');
    });

    
    test('валидно если verdict не передан', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('id123');
        // createSubmission.mockResolvedValue();

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'solution'
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(201);
        const result = res.json.mock.calls[0][0];
        expect(result.verdict).toBeUndefined();
    });

    test('создаёт submission с указанием баллов', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 2',
            verdict: 'OK',
            points: 1
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.points).toBe(1);
        expect(sent.text).toBe('hello world 2');
        expect(sent.submission_id).toBe('new-submission-id');
    });

    test('создаёт submission с указанием числа баллов в виде строки', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 2',
            verdict: 'OK',
            points: '1'
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.points).toBe(1);
        expect(sent.text).toBe('hello world 2');
        expect(sent.submission_id).toBe('new-submission-id');
    });

    test('создаёт submission с указанием 0 баллов', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 2',
            verdict: 'OK',
            points: 0
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.points).toBe(0);
        expect(sent.text).toBe('hello world 2');
        expect(sent.submission_id).toBe('new-submission-id');
    });

    test('создаёт submission с указанием нецелого числа баллов', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 2',
            verdict: 'OK',
            points: 1.5
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.points).toBe(1.5);
        expect(sent.text).toBe('hello world 2');
        expect(sent.submission_id).toBe('new-submission-id');
    });

    test('создаёт submission с указанием 0 баллов', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 0',
            verdict: 'OK',
            points: 0
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(createSubmission).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(201);

        const sent = res.json.mock.calls[0][0];
        expect(sent.task_id).toBe('uuid1');
        expect(sent.student_id).toBe('uuid2');
        expect(sent.verdict).toBe('OK');
        expect(sent.points).toBe(0);
        expect(sent.text).toBe('hello world 0');
        expect(sent.submission_id).toBe('new-submission-id');
    });

    test('Возвращает ошибку 400 при указании отрицательного числа баллов', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 0',
            verdict: 'OK',
            points: -1
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(res.json).toHaveBeenCalledWith({ error : 'Недопустимое значение points: -1' })
        expect(res.status).toHaveBeenCalledWith(400);
    });

    test('Возвращает ошибку 400 если количество баллов - не целое число', async () => {
        (uuidv4 as jest.Mock).mockReturnValue('new-submission-id');

        const req = mockReq({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 0',
            verdict: 'OK',
            points: '1a'
        });
        const res = mockRes();

        await PostSubmissionHandler(req, res);

        expect(res.json).toHaveBeenCalledWith({ error : 'Недопустимое значение points: 1a' })
        expect(res.status).toHaveBeenCalledWith(400);
    });

    test('Возвращает 500 при ошибке сервера', async () => {

        const app = express();
        app.use(express.json());
        app.post('/api/submissions', PostSubmissionHandler);


        (createSubmission as jest.Mock).mockRejectedValueOnce(new Error('DB error'))

        const res = await request(app)
        .post('/api/submissions')
        .send({
            task_id: 'uuid1',
            student_id: 'uuid2',
            text: 'hello world 2'
        })

        expect(res.status).toBe(500)
        expect(res.body.error).toBe('DB error')
    })
})
