const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const app = express();
const httpServer = createServer(app);

// Initialize Socket.IO server
// Allow all origins for simplicity in development, but restrict in production
const io = new Server(httpServer, {
  cors: {
    origin: "*", // Replace with your Salesforce domain(s) in production
    methods: ["GET", "POST"]
  }
});

// Middleware to parse JSON request bodies
app.use(express.json());

// --- gRPC Client Setup ---
const PROTO_FILE = 'calculator.proto'; // Your .proto file
const GRPC_SERVICE_URL = 'calculate-grpc-service-284810888760.us-central1.run.app:443'; // Your gRPC Cloud Run service URL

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
// Use grpc.credentials.createSsl() for secure connections to Cloud Run
const grpcClient = new calculatorProto.Calculator(
  GRPC_SERVICE_URL,
  grpc.credentials.createSsl()
);

// --- HTTP Endpoint for Apex Callouts ---
app.post('/calculate', (req, res) => {
  const { first_operand, second_operand, operation } = req.body;

  // Validate input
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

  // Make gRPC call
  grpcClient.Calculate(request, (err, response) => {
    if (err) {
      console.error('gRPC call error:', err);
      return res.status(500).json({ error: 'Failed to perform gRPC calculation.', details: err.details });
    }
    console.log('gRPC calculation successful:', response.result);
    res.json({ result: response.result });

    // Optional: Emit real-time update to connected Socket.IO clients (LWCs)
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

  // Example: Listen for messages from LWC
  socket.on('clientMessage', (msg) => {
    console.log('Message from LWC client:', msg);
    // You could process this message, perhaps trigger another gRPC call, etc.
    socket.emit('serverResponse', 'Received your message: ' + msg);
  });

  socket.on('disconnect', () => {
    console.log('A client disconnected via Socket.IO:', socket.id);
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
