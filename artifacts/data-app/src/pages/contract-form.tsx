import { useEffect, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, Save, Trash } from "lucide-react";
import {
  useGetContract,
  useCreateContract,
  useUpdateContract,
  useDeleteContract,
  getGetContractQueryKey,
  getListContractsQueryKey,
  getGetDashboardSummaryQueryKey
} from "@workspace/api-client-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

const contractSchema = z.object({
  contractNumber: z.string().min(1, "Contract Number is required"),
  contractName: z.string().min(1, "Contract Name is required"),
  clientVendor: z.string().min(1, "Client/Vendor is required"),
  contractType: z.enum(["revenue", "cost", "internal"]),
  status: z.enum(["active", "pending", "completed", "cancelled", "on_hold"]),
  startDate: z.string().optional().nullable(),
  endDate: z.string().optional().nullable(),
  contractValue: z.coerce.number().min(0, "Value must be positive"),
  budgetAmount: z.coerce.number().min(0, "Budget must be positive"),
  actualSpend: z.coerce.number().min(0, "Actual spend must be positive"),
  committedSpend: z.coerce.number().min(0, "Committed spend must be positive"),
  forecastedSpend: z.coerce.number().min(0, "Forecasted spend must be positive"),
  currency: z.string().default("USD"),
  department: z.string().optional().nullable(),
  projectCode: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

type ContractFormValues = z.infer<typeof contractSchema>;

export default function ContractForm() {
  const params = useParams();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const isNew = !params.id || params.id === "new";
  const id = isNew ? null : parseInt(params.id!);

  const { data: contract, isLoading } = useGetContract(id as number, { query: { enabled: !isNew && !!id, queryKey: getGetContractQueryKey(id as number) } });
  
  const createMutation = useCreateContract();
  const updateMutation = useUpdateContract();
  const deleteMutation = useDeleteContract();

  const form = useForm<ContractFormValues>({
    resolver: zodResolver(contractSchema),
    defaultValues: {
      contractNumber: "",
      contractName: "",
      clientVendor: "",
      contractType: "revenue",
      status: "pending",
      startDate: "",
      endDate: "",
      contractValue: 0,
      budgetAmount: 0,
      actualSpend: 0,
      committedSpend: 0,
      forecastedSpend: 0,
      currency: "USD",
      department: "",
      projectCode: "",
      description: "",
      notes: "",
    },
  });

  const initializedForId = useRef<number | null | "new">(null);

  useEffect(() => {
    if (isNew && initializedForId.current !== "new") {
      initializedForId.current = "new";
      form.reset({
        contractType: "revenue",
        status: "pending",
        currency: "USD",
      });
    } else if (contract && !isNew && initializedForId.current !== id) {
      initializedForId.current = id;
      form.reset({
        ...contract,
        status: contract.status as ContractFormValues["status"],
        contractType: contract.contractType as ContractFormValues["contractType"],
        startDate: contract.startDate?.split('T')[0] || "",
        endDate: contract.endDate?.split('T')[0] || "",
      });
    }
  }, [contract, isNew, id, form]);

  const onSubmit = async (data: ContractFormValues) => {
    try {
      if (isNew) {
        await createMutation.mutateAsync({ data });
        toast({ title: "Contract created successfully" });
        queryClient.invalidateQueries({ queryKey: getListContractsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
        setLocation("/contracts");
      } else {
        await updateMutation.mutateAsync({ id: id as number, data });
        toast({ title: "Contract updated successfully" });
        queryClient.invalidateQueries({ queryKey: getListContractsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetContractQueryKey(id as number) });
        queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
      }
    } catch (error) {
      toast({ title: "Failed to save contract", variant: "destructive" });
    }
  };

  const handleDelete = async () => {
    if (confirm("Are you sure you want to delete this contract?")) {
      try {
        await deleteMutation.mutateAsync({ id: id as number });
        toast({ title: "Contract deleted" });
        queryClient.invalidateQueries({ queryKey: getListContractsQueryKey() });
        setLocation("/contracts");
      } catch (error) {
        toast({ title: "Failed to delete", variant: "destructive" });
      }
    }
  };

  if (!isNew && isLoading) {
    return (
      <div className="p-6 max-w-4xl mx-auto space-y-6">
        <Skeleton className="h-10 w-48" />
        <Card><CardContent className="p-6"><Skeleton className="h-64 w-full" /></CardContent></Card>
      </div>
    );
  }

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-4 mb-6">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/contracts")}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{isNew ? "New Contract Entry" : "Edit Contract"}</h1>
          <p className="text-muted-foreground text-sm">{isNew ? "Add a new contract to the operating system" : contract?.contractNumber}</p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Core Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="contractNumber" render={({ field }) => (
                  <FormItem><FormLabel>Contract Number</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="contractName" render={({ field }) => (
                  <FormItem><FormLabel>Contract Name</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="clientVendor" render={({ field }) => (
                  <FormItem><FormLabel>Client / Vendor</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="contractType" render={({ field }) => (
                    <FormItem><FormLabel>Type</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="revenue">Revenue</SelectItem>
                          <SelectItem value="cost">Cost</SelectItem>
                          <SelectItem value="internal">Internal</SelectItem>
                        </SelectContent>
                      </Select>
                    <FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="status" render={({ field }) => (
                    <FormItem><FormLabel>Status</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl><SelectTrigger><SelectValue placeholder="Select status" /></SelectTrigger></FormControl>
                        <SelectContent>
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="on_hold">On Hold</SelectItem>
                          <SelectItem value="completed">Completed</SelectItem>
                          <SelectItem value="cancelled">Cancelled</SelectItem>
                        </SelectContent>
                      </Select>
                    <FormMessage /></FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="startDate" render={({ field }) => (
                    <FormItem><FormLabel>Start Date</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="endDate" render={({ field }) => (
                    <FormItem><FormLabel>End Date</FormLabel><FormControl><Input type="date" {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Financials</CardTitle>
                <CardDescription>Enter all amounts in base currency</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField control={form.control} name="currency" render={({ field }) => (
                  <FormItem><FormLabel>Currency</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl><SelectTrigger><SelectValue placeholder="Select currency" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="USD">USD - US Dollar</SelectItem>
                        <SelectItem value="EUR">EUR - Euro</SelectItem>
                        <SelectItem value="GBP">GBP - British Pound</SelectItem>
                      </SelectContent>
                    </Select>
                  <FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="contractValue" render={({ field }) => (
                  <FormItem><FormLabel>Total Contract Value</FormLabel><FormControl><Input type="number" step="0.01" {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="budgetAmount" render={({ field }) => (
                    <FormItem><FormLabel>Budget Amount</FormLabel><FormControl><Input type="number" step="0.01" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="forecastedSpend" render={({ field }) => (
                    <FormItem><FormLabel>Forecasted Total</FormLabel><FormControl><Input type="number" step="0.01" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="actualSpend" render={({ field }) => (
                    <FormItem><FormLabel>Actual Spend (To Date)</FormLabel><FormControl><Input type="number" step="0.01" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="committedSpend" render={({ field }) => (
                    <FormItem><FormLabel>Committed Spend</FormLabel><FormControl><Input type="number" step="0.01" {...field} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>
            
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-lg">Additional Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField control={form.control} name="department" render={({ field }) => (
                    <FormItem><FormLabel>Department</FormLabel><FormControl><Input {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="projectCode" render={({ field }) => (
                    <FormItem><FormLabel>Project Code</FormLabel><FormControl><Input {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
                  )} />
                </div>
                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem><FormLabel>Description</FormLabel><FormControl><Textarea className="resize-none h-20" {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem><FormLabel>Internal Notes</FormLabel><FormControl><Textarea className="resize-none h-20" {...field} value={field.value || ""} /></FormControl><FormMessage /></FormItem>
                )} />
              </CardContent>
            </Card>
          </div>

          <div className="flex items-center justify-between border-t border-border pt-6 pb-12">
            {!isNew ? (
              <Button type="button" variant="destructive" onClick={handleDelete} disabled={deleteMutation.isPending}>
                <Trash className="w-4 h-4 mr-2" /> Delete Contract
              </Button>
            ) : <div />}
            <div className="flex gap-4">
              <Button type="button" variant="outline" onClick={() => setLocation("/contracts")}>Cancel</Button>
              <Button type="submit" disabled={isSaving}>
                <Save className="w-4 h-4 mr-2" />
                {isSaving ? "Saving..." : "Save Contract"}
              </Button>
            </div>
          </div>
        </form>
      </Form>
    </div>
  );
}
