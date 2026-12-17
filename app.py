
from flask import Flask, jsonify, request, send_file
from flask_cors import CORS
from db import get_db_connection
from excel import export_inventory_to_excel
from datetime import date
from decimal import Decimal
import os

app = Flask(__name__)
CORS(app)


# --------------------------------------------------
# DATABASE HELPERS
# --------------------------------------------------

def convert_data(rows):
    result = []

    for row in rows:
        for key, value in row.items():
            if isinstance(value, Decimal):
                row[key] = float(value)

        result.append(row)

    return result


def get_customer_balance(cursor, customer_id):
    cursor.execute("""
        SELECT
            COALESCE(SUM(total_amount - paid_amount), 0) AS balance
        FROM sales
        WHERE customer_id = %s
    """, (customer_id,))

    sale_balance = cursor.fetchone()["balance"]

    cursor.execute("""
        SELECT COALESCE(SUM(amount), 0) AS received
        FROM payments
        WHERE customer_id = %s
    """, (customer_id,))

    received = cursor.fetchone()["received"]

    return float(sale_balance or 0) - float(received or 0)


def create_tables():
    connection = get_db_connection()
    cursor = connection.cursor()

    tables = [

        """
        CREATE TABLE IF NOT EXISTS customers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(150) NOT NULL,
            mobile VARCHAR(30) NOT NULL,
            address VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY unique_mobile (mobile)
        )
        """,

        """
        CREATE TABLE IF NOT EXISTS stock_history (
            id INT AUTO_INCREMENT PRIMARY KEY,
            product_id INT NOT NULL,
            activity VARCHAR(50) NOT NULL,
            quantity DECIMAL(12,2) NOT NULL,
            previous_stock DECIMAL(12,2) NOT NULL,
            new_stock DECIMAL(12,2) NOT NULL,
            notes VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """,

        """
        CREATE TABLE IF NOT EXISTS sales (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT NULL,
            total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
            paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
            due_date DATE NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """,

        """
        CREATE TABLE IF NOT EXISTS sale_items (
            id INT AUTO_INCREMENT PRIMARY KEY,
            sale_id INT NOT NULL,
            product_id INT NOT NULL,
            product_name VARCHAR(150) NOT NULL,
            quantity DECIMAL(12,2) NOT NULL,
            unit_price DECIMAL(12,2) NOT NULL,
            purchase_price DECIMAL(12,2) NOT NULL,
            total DECIMAL(12,2) NOT NULL
        )
        """,

        """
        CREATE TABLE IF NOT EXISTS payments (
            id INT AUTO_INCREMENT PRIMARY KEY,
            customer_id INT NOT NULL,
            amount DECIMAL(12,2) NOT NULL,
            payment_method VARCHAR(50) DEFAULT 'cash',
            notes VARCHAR(255),
            payment_date DATE NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """,

        """
        CREATE TABLE IF NOT EXISTS expenses (
            id INT AUTO_INCREMENT PRIMARY KEY,
            title VARCHAR(150) NOT NULL,
            category VARCHAR(100) NOT NULL,
            amount DECIMAL(12,2) NOT NULL,
            expense_date DATE NOT NULL,
            description VARCHAR(255),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    ]

    try:
        for sql in tables:
            cursor.execute(sql)

        connection.commit()

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# HOME
# --------------------------------------------------

@app.route("/")
def home():
    return jsonify({
        "message": "General Store Backend Running",
        "status": "Success"
    })


# --------------------------------------------------
# CATEGORIES
# --------------------------------------------------

@app.route("/api/categories", methods=["GET"])
def get_categories():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("SELECT * FROM categories ORDER BY name ASC")
        return jsonify(cursor.fetchall())

    finally:
        cursor.close()
        connection.close()


@app.route("/api/categories", methods=["POST"])
def add_category():
    data = request.get_json() or {}
    name = data.get("name", "").strip()

    if not name:
        return jsonify({"error": "Category name is required"}), 400

    connection = get_db_connection()
    cursor = connection.cursor()

    try:
        cursor.execute(
            "INSERT INTO categories (name) VALUES (%s)",
            (name,)
        )

        connection.commit()

        return jsonify({
            "message": "Category added successfully",
            "category_id": cursor.lastrowid
        }), 201

    except Exception as error:
        connection.rollback()
        return jsonify({"error": str(error)}), 400

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# INVENTORY
# --------------------------------------------------

@app.route("/api/products", methods=["GET"])
def get_products():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT products.*, categories.name AS category_name
            FROM products
            LEFT JOIN categories
            ON products.category_id = categories.id
            ORDER BY products.id DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


# ADD STOCK OR INCREASE EXISTING PRODUCT QUANTITY
@app.route("/api/products", methods=["POST"])
def add_product():
    data = request.get_json() or {}

    name = str(data.get("name", "")).strip()

    if not name:
        return jsonify({"error": "Product name is required"}), 400

    try:
        quantity = float(data.get("quantity", 0))
        purchase_price = float(data.get("purchase_price", 0))
        selling_price = float(data.get("selling_price", 0))
        low_stock_level = float(data.get("low_stock_level", 5))
        category_id = data.get("category_id") or None
        unit = data.get("unit", "piece")

        if quantity <= 0 or purchase_price < 0 or selling_price < 0:
            return jsonify({"error": "Invalid stock or price"}), 400

    except (TypeError, ValueError):
        return jsonify({"error": "Enter valid numeric values"}), 400

    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT * FROM products
            WHERE LOWER(name) = LOWER(%s)
            AND category_id <=> %s
            AND unit = %s
            LIMIT 1
            FOR UPDATE
        """, (name, category_id, unit))

        existing = cursor.fetchone()

        if existing:
            previous_stock = float(existing["quantity"])
            new_stock = previous_stock + quantity

            cursor.execute("""
                UPDATE products
                SET quantity = %s,
                    purchase_price = %s,
                    selling_price = %s,
                    low_stock_level = %s
                WHERE id = %s
            """, (
                new_stock,
                purchase_price,
                selling_price,
                low_stock_level,
                existing["id"]
            ))

            product_id = existing["id"]
            activity = "Stock Added"

        else:
            cursor.execute("""
                INSERT INTO products
                (name, category_id, quantity, unit,
                 purchase_price, selling_price, low_stock_level)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                name, category_id, quantity, unit,
                purchase_price, selling_price, low_stock_level
            ))

            product_id = cursor.lastrowid
            previous_stock = 0
            new_stock = quantity
            activity = "New Product"

        cursor.execute("""
            INSERT INTO stock_history
            (product_id, activity, quantity,
             previous_stock, new_stock, notes)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (
            product_id,
            activity,
            quantity,
            previous_stock,
            new_stock,
            "Stock received"
        ))

        connection.commit()

        return jsonify({
            "message": "Stock saved successfully",
            "product_id": product_id,
            "previous_stock": previous_stock,
            "new_stock": new_stock
        }), 201

    except Exception as error:
        connection.rollback()
        return jsonify({"error": str(error)}), 500

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# STOCK HISTORY
# --------------------------------------------------

@app.route("/api/stock-history", methods=["GET"])
def get_stock_history():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT
                stock_history.*,
                products.name AS product_name
            FROM stock_history
            LEFT JOIN products
            ON stock_history.product_id = products.id
            ORDER BY stock_history.id DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# CUSTOMERS
# --------------------------------------------------

@app.route("/api/customers", methods=["GET"])
def get_customers():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT
                customers.*,
                COALESCE(s.total_purchases, 0) AS total_purchases,
                COALESCE(s.total_paid, 0) AS total_paid,
                COALESCE(s.total_debt, 0) - COALESCE(p.total_received, 0)
                    AS outstanding_debt
            FROM customers
            LEFT JOIN (
                SELECT
                    customer_id,
                    SUM(total_amount) AS total_purchases,
                    SUM(paid_amount) AS total_paid,
                    SUM(total_amount - paid_amount) AS total_debt
                FROM sales
                GROUP BY customer_id
            ) s ON customers.id = s.customer_id
            LEFT JOIN (
                SELECT customer_id, SUM(amount) AS total_received
                FROM payments
                GROUP BY customer_id
            ) p ON customers.id = p.customer_id
            ORDER BY customers.id DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


@app.route("/api/customers", methods=["POST"])
def add_customer():
    data = request.get_json() or {}

    name = str(data.get("name", "")).strip()
    mobile = str(data.get("mobile", "")).strip()
    address = data.get("address", "")

    if not name or not mobile:
        return jsonify({"error": "Name and mobile are required"}), 400

    connection = get_db_connection()
    cursor = connection.cursor()

    try:
        cursor.execute("""
            INSERT INTO customers (name, mobile, address)
            VALUES (%s, %s, %s)
        """, (name, mobile, address))

        connection.commit()

        return jsonify({
            "message": "Customer added successfully",
            "customer_id": cursor.lastrowid
        }), 201

    except Exception as error:
        connection.rollback()
        return jsonify({"error": str(error)}), 400

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# SALES
# --------------------------------------------------

@app.route("/api/sales", methods=["GET"])
def get_sales():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT
                sales.*,
                customers.name AS customer_name,
                customers.mobile AS customer_mobile,
                (sales.total_amount - sales.paid_amount) AS remaining
            FROM sales
            LEFT JOIN customers
            ON sales.customer_id = customers.id
            ORDER BY sales.id DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


@app.route("/api/sales", methods=["POST"])
def add_sale():
    data = request.get_json() or {}
    items = data.get("items", [])
    customer_id = data.get("customer_id") or None

    if not items:
        return jsonify({"error": "Add at least one product"}), 400

    try:
        paid_amount = float(data.get("paid_amount", 0))
        if paid_amount < 0:
            raise ValueError()
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid paid amount"}), 400

    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        connection.start_transaction()

        if customer_id:
            cursor.execute(
                "SELECT id FROM customers WHERE id = %s FOR UPDATE",
                (customer_id,)
            )

            if not cursor.fetchone():
                raise ValueError("Customer not found")

        sale_total = 0
        prepared_items = []

        for item in items:
            product_id = item.get("product_id")
            quantity = float(item.get("quantity", 0))

            if not product_id or quantity <= 0:
                raise ValueError("Invalid product or quantity")

            cursor.execute("""
                SELECT * FROM products
                WHERE id = %s
                FOR UPDATE
            """, (product_id,))

            product = cursor.fetchone()

            if not product:
                raise ValueError("Product not found")

            available = float(product["quantity"])

            if quantity > available:
                raise ValueError(
                    "Insufficient stock for " + product["name"]
                )

            price = float(product["selling_price"])
            cost = float(product["purchase_price"])
            item_total = quantity * price

            sale_total += item_total

            prepared_items.append({
                "product": product,
                "quantity": quantity,
                "price": price,
                "cost": cost,
                "total": item_total
            })

        if paid_amount > sale_total:
            raise ValueError("Paid amount cannot exceed sale total")

        due_date = data.get("due_date") or None

        cursor.execute("""
            INSERT INTO sales
            (customer_id, total_amount, paid_amount, due_date)
            VALUES (%s, %s, %s, %s)
        """, (customer_id, sale_total, paid_amount, due_date))

        sale_id = cursor.lastrowid

        for item in prepared_items:
            product = item["product"]
            quantity = item["quantity"]
            new_stock = float(product["quantity"]) - quantity

            cursor.execute("""
                UPDATE products
                SET quantity = %s
                WHERE id = %s
            """, (new_stock, product["id"]))

            cursor.execute("""
                INSERT INTO sale_items
                (sale_id, product_id, product_name, quantity,
                 unit_price, purchase_price, total)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                sale_id,
                product["id"],
                product["name"],
                quantity,
                item["price"],
                item["cost"],
                item["total"]
            ))

            cursor.execute("""
                INSERT INTO stock_history
                (product_id, activity, quantity,
                 previous_stock, new_stock, notes)
                VALUES (%s, %s, %s, %s, %s, %s)
            """, (
                product["id"],
                "Sale",
                quantity,
                product["quantity"],
                new_stock,
                "Sale invoice #" + str(sale_id)
            ))

        connection.commit()

        return jsonify({
            "message": "Sale saved successfully",
            "sale_id": sale_id,
            "total": sale_total,
            "paid": paid_amount,
            "remaining": sale_total - paid_amount
        }), 201

    except Exception as error:
        connection.rollback()
        return jsonify({"error": str(error)}), 400

    finally:
        cursor.close()
        connection.close()


@app.route("/api/sales/<int:sale_id>/items", methods=["GET"])
def get_sale_items(sale_id):
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT * FROM sale_items
            WHERE sale_id = %s
        """, (sale_id,))

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# CUSTOMER PAYMENTS
# --------------------------------------------------

@app.route("/api/payments", methods=["GET"])
def get_payments():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT
                payments.*,
                customers.name AS customer_name
            FROM payments
            JOIN customers ON payments.customer_id = customers.id
            ORDER BY payments.id DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


@app.route("/api/payments", methods=["POST"])
def add_payment():
    data = request.get_json() or {}

    customer_id = data.get("customer_id")

    try:
        amount = float(data.get("amount", 0))
        if amount <= 0:
            raise ValueError()
    except (TypeError, ValueError):
        return jsonify({"error": "Enter a valid payment amount"}), 400

    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        connection.start_transaction()

        cursor.execute(
            "SELECT id FROM customers WHERE id = %s FOR UPDATE",
            (customer_id,)
        )

        if not cursor.fetchone():
            raise ValueError("Customer not found")

        balance = get_customer_balance(cursor, customer_id)

        if balance <= 0:
            raise ValueError("This customer has no outstanding debt")

        if amount > balance:
            raise ValueError("Payment exceeds outstanding balance")

        cursor.execute("""
            INSERT INTO payments
            (customer_id, amount, payment_method, notes, payment_date)
            VALUES (%s, %s, %s, %s, %s)
        """, (
            customer_id,
            amount,
            data.get("payment_method", "cash"),
            data.get("notes", ""),
            data.get("payment_date") or date.today()
        ))

        payment_id = cursor.lastrowid
        connection.commit()

        return jsonify({
            "message": "Payment saved successfully",
            "payment_id": payment_id,
            "remaining_balance": balance - amount
        }), 201

    except Exception as error:
        connection.rollback()
        return jsonify({"error": str(error)}), 400

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# CUSTOMER DEBT
# --------------------------------------------------

@app.route("/api/debt", methods=["GET"])
def get_debt():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT
                customers.id AS customer_id,
                customers.name,
                customers.mobile,
                customers.address,
                COALESCE(s.total_debt, 0) -
                    COALESCE(p.total_received, 0) AS outstanding_debt,
                s.last_due_date
            FROM customers
            LEFT JOIN (
                SELECT
                    customer_id,
                    SUM(total_amount - paid_amount) AS total_debt,
                    MAX(due_date) AS last_due_date
                FROM sales
                GROUP BY customer_id
            ) s ON customers.id = s.customer_id
            LEFT JOIN (
                SELECT customer_id, SUM(amount) AS total_received
                FROM payments
                GROUP BY customer_id
            ) p ON customers.id = p.customer_id
            HAVING outstanding_debt > 0
            ORDER BY outstanding_debt DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# EXPENSES
# --------------------------------------------------

@app.route("/api/expenses", methods=["GET"])
def get_expenses():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT * FROM expenses
            ORDER BY expense_date DESC, id DESC
        """)

        return jsonify(convert_data(cursor.fetchall()))

    finally:
        cursor.close()
        connection.close()


@app.route("/api/expenses", methods=["POST"])
def add_expense():
    data = request.get_json() or {}

    title = str(data.get("title", "")).strip()
    category = data.get("category", "")

    try:
        amount = float(data.get("amount", 0))
        if not title or not category or amount <= 0:
            raise ValueError()
    except (TypeError, ValueError):
        return jsonify({"error": "Enter valid expense details"}), 400

    connection = get_db_connection()
    cursor = connection.cursor()

    try:
        cursor.execute("""
            INSERT INTO expenses
            (title, category, amount, expense_date, description)
            VALUES (%s, %s, %s, %s, %s)
        """, (
            title,
            category,
            amount,
            data.get("expense_date") or date.today(),
            data.get("description", "")
        ))

        connection.commit()

        return jsonify({
            "message": "Expense saved successfully",
            "expense_id": cursor.lastrowid
        }), 201

    except Exception as error:
        connection.rollback()
        return jsonify({"error": str(error)}), 400

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# DASHBOARD SUMMARY
# --------------------------------------------------

@app.route("/api/dashboard", methods=["GET"])
def dashboard():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT
                COALESCE(SUM(total_amount), 0) AS total_sales,
                COALESCE(SUM(paid_amount), 0) AS total_paid
            FROM sales
            WHERE DATE(created_at) = CURDATE()
        """)
        today = cursor.fetchone()

        cursor.execute("""
            SELECT COALESCE(SUM(
                (sale_items.unit_price - sale_items.purchase_price)
                * sale_items.quantity
            ), 0) AS profit
            FROM sale_items
            JOIN sales ON sale_items.sale_id = sales.id
            WHERE DATE(sales.created_at) = CURDATE()
        """)
        profit = cursor.fetchone()["profit"]

        cursor.execute("""
            SELECT COALESCE(SUM(quantity), 0) AS stock
            FROM products
        """)
        stock = cursor.fetchone()["stock"]

        cursor.execute("""
            SELECT
                COALESCE(SUM(s.total_debt), 0) -
                COALESCE(SUM(p.total_received), 0) AS debt
            FROM (
                SELECT customer_id,
                SUM(total_amount - paid_amount) AS total_debt
                FROM sales
                WHERE customer_id IS NOT NULL
                GROUP BY customer_id
            ) s
            LEFT JOIN (
                SELECT customer_id, SUM(amount) AS total_received
                FROM payments
                GROUP BY customer_id
            ) p ON s.customer_id = p.customer_id
        """)
        debt = cursor.fetchone()["debt"]

        return jsonify({
            "today_sales": float(today["total_sales"]),
            "today_paid": float(today["total_paid"]),
            "today_profit": float(profit or 0),
            "total_stock": float(stock or 0),
            "customer_debt": float(debt or 0)
        })

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# REPORTS
# --------------------------------------------------

@app.route("/api/reports", methods=["GET"])
def get_reports():
    start_date = request.args.get("start_date")
    end_date = request.args.get("end_date")

    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        date_filter = ""
        params = []

        if start_date and end_date:
            date_filter = "WHERE DATE(created_at) BETWEEN %s AND %s"
            params = [start_date, end_date]

        cursor.execute("""
            SELECT
                COALESCE(SUM(total_amount), 0) AS total_sales,
                COALESCE(SUM(paid_amount), 0) AS total_paid
            FROM sales
            """ + date_filter, params)

        sales = cursor.fetchone()

        item_filter = ""
        item_params = []

        if start_date and end_date:
            item_filter = "WHERE DATE(s.created_at) BETWEEN %s AND %s"
            item_params = [start_date, end_date]

        cursor.execute("""
            SELECT COALESCE(SUM(
                (si.unit_price - si.purchase_price) * si.quantity
            ), 0) AS gross_profit
            FROM sale_items si
            JOIN sales s ON si.sale_id = s.id
            """ + item_filter, item_params)

        profit = cursor.fetchone()["gross_profit"]

        expense_filter = ""
        expense_params = []

        if start_date and end_date:
            expense_filter = "WHERE expense_date BETWEEN %s AND %s"
            expense_params = [start_date, end_date]

        cursor.execute("""
            SELECT COALESCE(SUM(amount), 0) AS total_expenses
            FROM expenses
            """ + expense_filter, expense_params)

        expenses = cursor.fetchone()["total_expenses"]

        gross_profit = float(profit or 0)
        total_expenses = float(expenses or 0)

        return jsonify({
            "total_sales": float(sales["total_sales"]),
            "total_paid": float(sales["total_paid"]),
            "gross_profit": gross_profit,
            "total_expenses": total_expenses,
            "net_profit": gross_profit - total_expenses
        })

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# EXCEL EXPORT - INVENTORY
# --------------------------------------------------

@app.route("/api/export-excel", methods=["GET"])
def download_excel():
    connection = get_db_connection()
    cursor = connection.cursor(dictionary=True)

    try:
        cursor.execute("""
            SELECT products.*, categories.name AS category_name
            FROM products
            LEFT JOIN categories
            ON products.category_id = categories.id
            ORDER BY products.id DESC
        """)

        products = convert_data(cursor.fetchall())

        export_inventory_to_excel(products)

        file_path = os.path.join(
            os.path.dirname(__file__),
            "inventory.xlsx"
        )

        return send_file(
            file_path,
            as_attachment=True,
            download_name="General_Store_Inventory.xlsx"
        )

    except Exception as error:
        return jsonify({"error": str(error)}), 500

    finally:
        cursor.close()
        connection.close()


# --------------------------------------------------
# START SERVER
# --------------------------------------------------

if __name__ == "__main__":
    create_tables()
    app.run(debug=True)
