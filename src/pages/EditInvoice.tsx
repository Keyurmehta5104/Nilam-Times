import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { InvoiceData, InvoiceItem } from "@/types/invoice";
import { useClients } from "@/hooks/useClients";
import { useInvoices } from "@/hooks/useInvoices";
import InvoiceSheet from "@/components/InvoiceSheet";
import Layout from "@/components/Layout";
import PageHeader, { HeaderButton } from "@/components/PageHeader";
import PageStatus from "@/components/PageStatus";
import { Save, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { calculateInvoiceTotals, roundMoney } from "@/utils/money";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const generateId = () => Math.random().toString(36).substr(2, 9);

const createEmptyItem = (): InvoiceItem => ({
  id: generateId(),
  particular: "",
  hsnCode: "9102",
  perPic: "PIC",
  qty: 0,
  rate: 0,
  amount: 0,
});

const EditInvoice = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { getOrCreateClient, clients } = useClients();
  const { fetchInvoiceWithItems, updateInvoice, deleteInvoice } = useInvoices({ autoFetch: false });
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<InvoiceData | null>(null);

  useEffect(() => {
    if (id) loadInvoice(id);
  }, [id]);

  const loadInvoice = async (invoiceId: string) => {
    const result = await fetchInvoiceWithItems(invoiceId);
    if (result) {
      const { invoice, items } = result;
      setData({
        bookNo: invoice.book_no || "",
        invoiceNo: invoice.invoice_no,
        invoiceDate: invoice.invoice_date,
        state: invoice.state || "",
        code: invoice.code || "",
        despatchedBy: invoice.despatched_by || "",
        lrNumber: invoice.lr_number || "",
        dateOfSupply: invoice.date_of_supply || "",
        placeOfSupply: invoice.place_of_supply || invoice.clients?.place_of_supply || "",
        customerName: invoice.clients?.name || "",
        customerAddress: invoice.customer_address || invoice.clients?.address || "",
        customerGstin: invoice.customer_gstin || invoice.clients?.gstin || "",
        customerState: invoice.customer_state || invoice.clients?.state || "",
        customerCode: invoice.customer_code || invoice.clients?.code || "",
        items: items.length > 0 ? items.map((item) => ({
          id: item.id,
          particular: item.particular,
          hsnCode: item.hsn_code || "",
          perPic: item.per_pic || "",
          qty: Number(item.qty),
          rate: Number(item.rate),
          amount: Number(item.amount),
        })) : [createEmptyItem()],
        cgstPercent: Number(invoice.cgst_percent),
        sgstPercent: Number(invoice.sgst_percent),
        igstPercent: Number(invoice.igst_percent),
      });
    }
    setLoading(false);
  };

  const handleFieldChange = (field: keyof InvoiceData, value: string) => {
    setData((prev) => prev ? { ...prev, [field]: value } : prev);
  };

  const handleItemChange = (id: string, field: keyof InvoiceItem, value: string | number) => {
    setData((prev) => prev ? {
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== id) return item;
        const updated = { ...item, [field]: value };
        if (field === "qty" || field === "rate") {
          updated.amount = roundMoney(updated.qty * updated.rate);
        }
        return updated;
      }),
    } : prev);
  };

  const handleAddItem = () => {
    setData((prev) => prev ? {
      ...prev,
      items: [...prev.items, createEmptyItem()],
    } : prev);
  };

  const handleRemoveItem = (itemId: string) => {
    if (!data || data.items.length === 1) return;
    setData((prev) => prev ? {
      ...prev,
      items: prev.items.filter((item) => item.id !== itemId),
    } : prev);
  };

  const handleTaxChange = (tax: "cgstPercent" | "sgstPercent" | "igstPercent", value: number) => {
    setData((prev) => prev ? { ...prev, [tax]: value } : prev);
  };

  const handleSave = async () => {
    if (!data || !id) return;

    if (!data.customerName.trim()) {
      toast({ title: "Error", description: "Please enter customer name", variant: "destructive" });
      return;
    }

    if (!data.invoiceNo.trim()) {
      toast({ title: "Error", description: "Please enter invoice number", variant: "destructive" });
      return;
    }

    const validItems = data.items.filter((item) => item.particular.trim() !== "");
    if (validItems.length === 0) {
      toast({ title: "Error", description: "Please add at least one item", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const client = await getOrCreateClient({
        name: data.customerName.toUpperCase(),
        address: data.customerAddress || null,
        gstin: data.customerGstin || null,
        state: data.customerState || null,
        code: data.customerCode || null,
        place_of_supply: data.placeOfSupply || null,
      });

      if (!client) {
        setSaving(false);
        return;
      }

      const {
        subtotal,
        cgstAmount,
        sgstAmount,
        igstAmount,
        roundOff,
        grandTotal,
      } = calculateInvoiceTotals({
        subtotal: data.items.reduce((sum, item) => sum + roundMoney(item.amount), 0),
        cgstPercent: data.cgstPercent,
        sgstPercent: data.sgstPercent,
        igstPercent: data.igstPercent,
      });

      const invoiceData = {
        client_id: client.id,
        book_no: data.bookNo || null,
        invoice_no: data.invoiceNo,
        invoice_date: data.invoiceDate,
        state: data.state || null,
        code: data.code || null,
        despatched_by: data.despatchedBy || null,
        lr_number: data.lrNumber || null,
        date_of_supply: data.dateOfSupply || null,
        place_of_supply: data.placeOfSupply || null,
        customer_address: data.customerAddress || null,
        customer_gstin: data.customerGstin || null,
        customer_state: data.customerState || null,
        customer_code: data.customerCode || null,
        subtotal,
        cgst_percent: data.cgstPercent,
        sgst_percent: data.sgstPercent,
        igst_percent: data.igstPercent,
        cgst_amount: cgstAmount,
        sgst_amount: sgstAmount,
        igst_amount: igstAmount,
        round_off: roundOff,
        grand_total: grandTotal,
      };

      const items = validItems.map((item, index) => ({
        sr_no: index + 1,
        particular: item.particular,
        hsn_code: item.hsnCode || null,
        per_pic: item.perPic || null,
        qty: item.qty,
        rate: roundMoney(item.rate),
        amount: roundMoney(item.amount),
      }));

      const result = await updateInvoice(id, invoiceData, items);
      if (result) {
        navigate(`/invoice/${id}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    setDeleting(true);
    try {
      const success = await deleteInvoice(id);
      if (success) {
        navigate('/invoices');
      }
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <Layout>
        <PageStatus loading message="Loading invoice..." />
      </Layout>
    );
  }

  if (!data) {
    return (
      <Layout>
        <PageStatus message="Invoice not found" onBack={() => navigate("/invoices")} />
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="py-4 sm:py-6 px-3 sm:px-6">
        <PageHeader
          title={`Edit Invoice ${data.invoiceNo ? `#${data.invoiceNo}` : ""}`.trim()}
          subtitle="Make changes to the bill below, then update"
          onBack={() => navigate(-1)}
          actions={
            <>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <HeaderButton variant="danger" disabled={deleting}>
                    <Trash2 className="h-4 w-4" /> {deleting ? "Deleting..." : "Delete"}
                  </HeaderButton>
                </AlertDialogTrigger>
                <AlertDialogContent className="rounded-2xl">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete Invoice?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete this invoice. This action cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} className="rounded-xl bg-red-600 hover:bg-red-700">
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              <HeaderButton variant="solid" onClick={handleSave} disabled={saving}>
                <Save className="h-4 w-4" /> {saving ? "Saving..." : <><span className="sm:hidden">Update</span><span className="hidden sm:inline">Update Invoice</span></>}
              </HeaderButton>
            </>
          }
        />

        <div className="max-w-6xl mx-auto overflow-x-auto pb-2">
          <InvoiceSheet
            data={data}
            clients={clients}
            onFieldChange={handleFieldChange}
            onItemChange={handleItemChange}
            onTaxChange={handleTaxChange}
          />
        </div>
      </div>
    </Layout>
  );
};

export default EditInvoice;
