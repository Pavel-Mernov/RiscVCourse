# MCP ЮKassa

Адаптер использует официальный Python MCP SDK, Streamable HTTP и Bearer. Перед вызовом запрашивается каталог текущей сессии. Проверяются наличие инструментов, валидность JSON Schema и аргументы. Registry ограничен инструментами `create_payment`, `get_payment` и `get_payments_list`. Политика ограничивает их использование финансовым контуром. Логи содержат имя инструмента и исход.

```sh
docker compose exec api python manage.py prepare_test_shop
docker compose exec api python manage.py yookassa_tools --verify-test-shop
docker compose exec api python manage.py deepseek_check
```

Оплачиваемый заказ требует `PAYMENTS_ENABLED=true` и контрольный тестовый платёж для сверки пары MCP-токена и REST test-ключа. Настройка `prepare_test_shop` создаёт неоплаченный контрольный платёж через REST с тестовым ключом, сохраняет его ID для магазина и проверяет через MCP и REST. Известный ID из `YOOKASSA_TEST_PROBE_PAYMENT_ID` имеет приоритет. При оформлении заказов REST используется для независимой проверки. Для создания используется документированное описание с UUID заказа. Поля запроса берутся из серверного снимка предложения и проверяются по живой схеме. Неоднозначный ответ открывает сверку, а повторное создание не отправляется. [ЮKassa MCP](https://yookassa.ru/developers/payment-acceptance/integration-scenarios/mcp-server/tools)
