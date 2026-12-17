
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
import os

EXCEL_FILE = os.path.join(os.path.dirname(__file__), "inventory.xlsx")


def export_inventory_to_excel(products):
    if os.path.exists(EXCEL_FILE):
        workbook = load_workbook(EXCEL_FILE)
        sheet = workbook.active
    else:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Inventory"

        headers = [
            "ID",
            "Product Name",
            "Category",
            "Quantity",
            "Unit",
            "Purchase Price",
            "Selling Price",
            "Low Stock Level"
        ]

        sheet.append(headers)

        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill(
                start_color="1F4E78",
                end_color="1F4E78",
                fill_type="solid"
            )
            cell.alignment = Alignment(horizontal="center")

    # Remove old product records
    if sheet.max_row > 1:
        sheet.delete_rows(2, sheet.max_row)

    # Add latest database records
    for product in products:
        sheet.append([
            product.get("id"),
            product.get("name"),
            product.get("category_name"),
            product.get("quantity"),
            product.get("unit"),
            product.get("purchase_price"),
            product.get("selling_price"),
            product.get("low_stock_level")
        ])

    workbook.save(EXCEL_FILE)
