const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const app = express();
const httpServer = createServer(app);

// --- Socket.IO Server Initialization with Specific CORS Origin ---
const io = new Server(httpServer, {
  cors: {
    // IMPORTANT: Replace 'https://chuvadi-dev-ed.lightning.force.com' with your actual Salesforce org domain.
    // If you have multiple Salesforce domains (e.g., sandboxes, custom domains), list them as an array:
    // origin: ["https://chuvadi-dev-ed.lightning.force.com", "https://your-another-org.lightning.force.com"],
    origin: process.env.SALESFORCE_ORIGIN || "https://chuvadi-dev-ed.lightning.force.com",
    methods: ["GET", "POST"]
  }
});

// Middleware to parse JSON request bodies
app.use(express.json());

// --- gRPC Client Setup ---
const PROTO_FILE = 'calculator.proto'; // Your .proto file
const GRPC_SERVICE_URL = process.env.GRPC_SERVICE_URL || 'calculate-grpc-service-284810888760.us-central1.run.app:443'; // Your gRPC Cloud Run service URL

// Load the protobuf definition
const packageDefinition = protoLoader.loadSync(
  PROTO_FILE,
  {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true
  });
const calculatorProto = grpc.loadPackageDefinition(packageDefinition).calculator;

// Create gRPC client instance
const grpcClient = new calculatorProto.Calculator(
  GRPC_SERVICE_URL,
  grpc.credentials.createSsl()
);

// --- HTTP Endpoint for Apex Callouts ---
app.post('/calculate', (req, res) => {
  const { first_operand, second_operand, operation } = req.body;

  if (typeof first_operand !== 'number' || typeof second_operand !== 'number' || !operation) {
    return res.status(400).json({ error: 'Invalid input. Please provide first_operand, second_operand, and operation.' });
  }

  let grpcOperation;
  switch (operation.toUpperCase()) {
    case 'ADD':
      grpcOperation = calculatorProto.Operation.ADD;
      break;
    case 'SUBTRACT':
      grpcOperation = calculatorProto.Operation.SUBTRACT;
      break;
    default:
      return res.status(400).json({ error: 'Unsupported operation. Use ADD or SUBTRACT.' });
  }

  const request = {
    first_operand: first_operand,
    second_operand: second_operand,
    operation: grpcOperation
  };

  grpcClient.Calculate(request, (err, response) => {
    if (err) {
      console.error('gRPC call error:', err);
      return res.status(500).json({ error: 'Failed to perform gRPC calculation.', details: err.details });
    }
    console.log('gRPC calculation successful:', response.result);
    res.json({ result: response.result });

    // Emit real-time update to connected Socket.IO clients (LWCs)
    io.emit('calculationResult', { 
        firstOperand: first_operand,
        secondOperand: second_operand,
        operation: operation,
        result: response.result,
        timestamp: new Date().toISOString()
    });
  });
});

// --- Socket.IO Event Handling (for LWC real-time updates) ---
io.on('connection', (socket) => {
  console.log('A client connected via Socket.IO:', socket.id);

  // Listen for calculation requests from LWC
  socket.on('performCalculation', (data) => {
    console.log('Received calculation request from LWC:', data);
    const { first_operand, second_operand, operation, recordId } = data;

    let grpcOperation;
    switch (operation.toUpperCase()) {
      case 'ADD':
        grpcOperation = calculatorProto.Operation.ADD;
        break;
      case 'SUBTRACT':
        grpcOperation = calculatorProto.Operation.SUBTRACT;
        break;
      default:
        console.error('Unsupported operation from LWC:', operation);
        socket.emit('calculationError', { message: 'Unsupported operation.' });
        return;
    }

    const request = {
      first_operand: first_operand,
      second_operand: second_operand,
      operation: grpcOperation
    };

    grpcClient.Calculate(request, (err, response) => {
      if (err) {
        console.error('gRPC call error from LWC triggered request:', err);
        socket.emit('calculationError', { message: 'Failed to perform gRPC calculation.', details: err.details });
        return;
      }
      console.log('gRPC calculation successful (from LWC trigger):', response.result);
      // Emit the result back to the specific client that requested it, and also broadcast
      io.emit('calculationResult', { // Using io.emit to broadcast to all connected clients
          firstOperand: first_operand,
          secondOperand: second_operand,
          operation: operation,
          result: response.result,
          timestamp: new Date().toISOString(),
          requestedByRecordId: recordId // Include the recordId for context if needed
      });
    });
  });

  socket.on('disconnect', () => {
    console.log('A client disconnected via Socket.IO:', socket.id);
  });

  socket.on('connect_error', (error) => {
    console.error('Socket.IO server-side connection error:', error);
  });
});

// --- Health Check Endpoint (for Cloud Run) ---
app.get('/_ah/health', (req, res) => {
  res.status(200).send('ok');
});

// Start the server
const PORT = process.env.PORT || 8080;
httpServer.listen(PORT, () => {
  console.log(`Intermediary service listening on port ${PORT}`);
});
